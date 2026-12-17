import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import type Stripe from 'stripe';
import { loadDonationConfig } from '../config';
import { createMemoryEventStore } from '../eventStore';
import { createAccountAlertHandlers } from '../handlers/accountAlerts';
import { createMonthlyHandlers } from '../handlers/monthly';
import { createOneTimeHandlers } from '../handlers/oneTime';
import { idOf } from '../handlers/shared';
import { createStripeClient, STRIPE_API_VERSION } from '../stripe';
import { readJson, startServer } from '../__tests__/helpers';

/**
 * End-to-end run against the Stripe test environment: creates real one-time and monthly donations
 * through the service, confirms them like the app would and feeds the results back as signed webhook
 * events. The service runs with its own restricted key, so this also proves that the permissions
 * listed in README.md are sufficient. Only the renewal test needs another key (test clocks).
 */
const secretKey = process.env.STRIPE_SECRET_KEY ?? '';
if (!/^(sk|rk)_test_/.test(secretKey)) {
  throw new Error('E2E braucht STRIPE_SECRET_KEY im Testmodus (sk_test_…); Live-Schlüssel werden nie verwendet');
}

// Signs the replayed events, valid for this run only.
const signingKey = `whsec_${randomBytes(16).toString('hex')}`;
// The app's payment sheet supplies its own return URL; a server-side confirm needs one as well.
const RETURN_URL = 'https://example.org/e2e-return';
const EMAIL = 'e2e-spende@example.org';

const config = loadDonationConfig({
  DONATIONS_PUBLIC_URL: 'http://localhost:3000',
  ...process.env,
  DONATIONS_ENABLED: 'true',
  STRIPE_WEBHOOK_SECRET: signingKey,
});
const stripe = createStripeClient(secretKey);
let server: Awaited<ReturnType<typeof startServer>>;

beforeAll(async () => {
  server = await startServer({
    config,
    stripe,
    eventStore: createMemoryEventStore(),
    webhookHandlers: {
      ...createOneTimeHandlers(),
      ...createMonthlyHandlers({ stripe, organization: config.organization }),
      ...createAccountAlertHandlers({ stripe }),
    },
  });
});
afterAll(async () => server?.close());

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${server.url}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      'idempotency-key': randomUUID(),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const donation = (paymentMethodId: string, overrides: Record<string, unknown> = {}) => ({
  amountCents: 1000,
  coverFees: true,
  email: EMAIL,
  paymentMethodId,
  platform: 'ios',
  appVersion: '0.0.0',
  ...overrides,
});

/** 10 € monatlich mit Gebührenübernahme, wie die App ihn anzeigt */
const MONTHLY_EXPECTED = { expectedChargedAmountCents: 1049 };

const donate = async (paymentMethodId: string) => {
  const response = await call('POST', '/one-time', donation(paymentMethodId, { expectedChargedAmountCents: 1041 }));
  expect(response.status).toBe(200);
  return readJson(response) as Promise<{ paymentIntentId: string; chargedAmountCents: number }>;
};

const waitFor = async <T>(what: string, read: () => Promise<T>, done: (value: T) => boolean): Promise<T> => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Zeitüberschreitung: ${what}`);
};

const waitForIntent = (id: string, status: Stripe.PaymentIntent.Status) =>
  waitFor(
    `${id} → ${status}`,
    () => stripe.paymentIntents.retrieve(id),
    (intent) => intent.status === status,
  );

const deliverWebhook = (type: Stripe.Event['type'], object: unknown, eventId = `evt_e2e_${randomUUID()}`) => {
  const payload = JSON.stringify({
    id: eventId,
    object: 'event',
    type,
    api_version: STRIPE_API_VERSION,
    created: Math.floor(Date.now() / 1000),
    data: { object },
  });
  return fetch(`${server.url}/stripe-webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload, secret: signingKey }),
    },
    body: payload,
  });
};

/** Stripe's test PaymentMethod for DE89 3704 0044 0532 0130 00: the debit succeeds after a moment. */
const SEPA_SUCCESS = 'pm_sepaDebit_success_de';

const mandateData = {
  customer_acceptance: {
    type: 'online' as const,
    online: { ip_address: '192.0.2.1', user_agent: 'donations-e2e' },
  },
};

const expectOwnIntent = (intent: Stripe.PaymentIntent) => {
  expect(intent.amount).toBe(1041);
  expect(intent.currency).toBe('eur');
  expect(intent.receipt_email).toBe(EMAIL);
  expect(intent.metadata).toMatchObject({ source: 'democracy-app', interval: 'one_time', base_amount: '1000' });
};

describe('Einzelspenden gegen Stripe (Testmodus)', () => {
  it('Karte: anlegen, bestätigen, Webhook genau einmal verarbeiten', async () => {
    const { paymentIntentId, chargedAmountCents } = await donate('pm_card_visa');
    expect(chargedAmountCents).toBe(1041);

    await stripe.paymentIntents.confirm(paymentIntentId, { return_url: RETURN_URL });
    const intent = await waitForIntent(paymentIntentId, 'succeeded');
    expectOwnIntent(intent);

    const eventId = `evt_e2e_${randomUUID()}`;
    const deliver = async () => readJson(await deliverWebhook('payment_intent.succeeded', intent, eventId));
    expect(await deliver()).toEqual({ received: true });
    expect(await deliver()).toEqual({ received: true, duplicate: true });
  });

  it('SEPA-Lastschrift: anlegen, mit Mandat bestätigen, Eingang abwarten', async () => {
    const { paymentIntentId } = await donate(SEPA_SUCCESS);

    await stripe.paymentIntents.confirm(paymentIntentId, { return_url: RETURN_URL, mandate_data: mandateData });
    const intent = await waitForIntent(paymentIntentId, 'succeeded');
    expectOwnIntent(intent);

    // A one-time SEPA donation uses a single-use mandate; its end raises no treasurer notice.
    const charge = await stripe.charges.retrieve(String(intent.latest_charge));
    const mandateId = charge.payment_method_details?.sepa_debit?.mandate;
    expect(mandateId).toBeTruthy();
    expect((await stripe.mandates.retrieve(String(mandateId))).type).toBe('single_use');

    expect(await readJson(await deliverWebhook('payment_intent.succeeded', intent))).toEqual({ received: true });
  });
});

describe('Dauerspenden gegen Stripe (Testmodus)', () => {
  const createDonor = () => {
    const authorization = `DonorKey ${randomBytes(32).toString('base64url')}`;
    const headers = (subscriptionId?: string): Record<string, string> => ({
      authorization,
      ...(subscriptionId ? { 'donation-subscription': subscriptionId } : {}),
    });
    const start = async (paymentMethodId: string, known?: string) => {
      const response = await call('POST', '/monthly', donation(paymentMethodId, MONTHLY_EXPECTED), headers(known));
      expect(response.status).toBe(200);
      const created = (await readJson(response)) as { clientSecret: string; subscriptionId: string };
      return { ...created, intentId: created.clientSecret.split('_secret_')[0] };
    };
    const manage = (method: string, subscriptionId: string, body?: unknown, path = '/monthly') =>
      call(method, path, body, headers(subscriptionId));
    return { headers, start, manage };
  };

  const paidInvoice = async (subscriptionId: string, reason: Stripe.Invoice.BillingReason) => {
    const invoices = await waitFor(
      `bezahlte Rechnung (${reason})`,
      () => stripe.invoices.list({ subscription: subscriptionId, status: 'paid' }),
      (list) => list.data.some((invoice) => invoice.billing_reason === reason),
    );
    return invoices.data.find((invoice) => invoice.billing_reason === reason) as Stripe.Invoice;
  };

  const chargeOf = async (invoice: Stripe.Invoice): Promise<Stripe.Charge> => {
    const payments = await stripe.invoicePayments.list({ invoice: invoice.id as string });
    const intentId = idOf(payments.data[0].payment.payment_intent as string | { id: string }) as string;
    const intent = await stripe.paymentIntents.retrieve(intentId, { expand: ['latest_charge'] });
    expect(intent.metadata).toMatchObject({ source: 'democracy-app', interval: 'monthly' });
    return intent.latest_charge as Stripe.Charge;
  };

  it('Karte: abgelehnter Versuch wird ersetzt, dann quittieren, ändern, kündigen, neu beginnen', async () => {
    const donor = createDonor();
    const declined = await donor.start('pm_card_visa');
    const confirmed = stripe.paymentIntents.confirm(declined.intentId, {
      payment_method: 'pm_card_chargeDeclined',
      return_url: RETURN_URL,
    });
    await expect(confirmed).rejects.toMatchObject({ code: 'card_declined' });

    // Second attempt in the same payment sheet: the unpaid subscription is replaced.
    const { subscriptionId, intentId } = await donor.start('pm_card_visa', declined.subscriptionId);
    expect((await stripe.subscriptions.retrieve(declined.subscriptionId)).status).toBe('incomplete_expired');
    await stripe.paymentIntents.confirm(intentId, { payment_method: 'pm_card_visa', return_url: RETURN_URL });

    const status = await waitFor(
      'Dauerspende aktiv',
      async () => readJson(await donor.manage('GET', subscriptionId)),
      (value) => value.status === 'active' && value.paymentMethod !== null,
    );
    expect(status).toMatchObject({
      baseAmountCents: 1000,
      amountCents: 1049,
      coverFees: true,
      cancelAtPeriodEnd: false,
      firstPaymentPending: false,
      paymentMethod: { type: 'card', label: 'Karte (•••• 4242)' },
    });

    // Nobody else gets access, and the donor cannot set up a second one by accident.
    const stranger = createDonor();
    expect((await stranger.manage('GET', subscriptionId)).status).toBe(404);
    expect((await stranger.manage('DELETE', subscriptionId)).status).toBe(404);
    const second = await call(
      'POST',
      '/monthly',
      donation('pm_card_visa', MONTHLY_EXPECTED),
      donor.headers(subscriptionId),
    );
    expect((await readJson(second)).error.code).toBe('subscription_exists');

    const invoice = await paidInvoice(subscriptionId, 'subscription_create');
    expect(await readJson(await deliverWebhook('invoice.paid', invoice))).toEqual({ received: true });
    const charge = await chargeOf(invoice);
    expect(charge.receipt_email).toBe(EMAIL);
    expect(charge.description).toContain('Monatliche Spende an');
    expect(charge.metadata).toMatchObject({ source: 'democracy-app', interval: 'monthly' });
    // Delivered again after a restart (other event ID): nothing changes.
    expect(await readJson(await deliverWebhook('invoice.paid', invoice))).toEqual({ received: true });

    const changed = await readJson(
      await donor.manage('PATCH', subscriptionId, {
        amountCents: 1500,
        coverFees: false,
        expectedChargedAmountCents: 1500,
      }),
    );
    expect(changed).toMatchObject({ amountCents: 1500, baseAmountCents: 1500, coverFees: false });

    const portal = await readJson(await donor.manage('POST', subscriptionId, undefined, '/monthly/portal-session'));
    expect(portal.url).toMatch(/^https:\/\/billing\.stripe\.com\//);

    expect(await readJson(await donor.manage('DELETE', subscriptionId))).toMatchObject({
      status: 'active',
      cancelAtPeriodEnd: true,
    });

    // A cancelled donation does not block a new one and ends as soon as the new one exists.
    const next = await donor.start('pm_card_visa', subscriptionId);
    expect((await stripe.subscriptions.retrieve(subscriptionId)).status).toBe('canceled');
    expect(await readJson(await donor.manage('DELETE', next.subscriptionId))).toMatchObject({
      status: 'incomplete_expired',
    });
  });

  it('SEPA-Lastschrift: aktiv, während die erste Abbuchung noch läuft', async () => {
    const donor = createDonor();
    const { subscriptionId, intentId } = await donor.start(SEPA_SUCCESS);
    await stripe.paymentIntents.confirm(intentId, {
      payment_method: SEPA_SUCCESS,
      return_url: RETURN_URL,
      mandate_data: mandateData,
    });
    const status = await waitFor(
      'Dauerspende aktiv',
      async () => readJson(await donor.manage('GET', subscriptionId)),
      (value) => value.status === 'active',
    );
    expect(status.paymentMethod?.label ?? 'SEPA-Lastschrift (•••• 3000)').toBe('SEPA-Lastschrift (•••• 3000)');

    const invoice = await paidInvoice(subscriptionId, 'subscription_create');
    expect((await readJson(await donor.manage('GET', subscriptionId))).firstPaymentPending).toBe(false);
    expect(await readJson(await deliverWebhook('invoice.paid', invoice))).toEqual({ received: true });
    expect((await chargeOf(invoice)).receipt_email).toBe(EMAIL);
    await stripe.subscriptions.cancel(subscriptionId);
  });

  // Stripes Test-IBAN …3003 bleibt mindestens drei Minuten „processing“. Belegt die Annahme, auf der
  // firstPaymentPending beruht: Die Dauerspende ist schon aktiv, während die erste Lastschrift läuft.
  // Und solange sie läuft, wird nichts ersetzt oder sofort beendet.
  it('SEPA mit verzögertem Eingang: aktiv und „wird eingezogen“, Kündigen erst zum Periodenende', async () => {
    const publishable = createStripeClient(config.stripe.publishableKey as string);
    const method = await publishable.paymentMethods.create({
      type: 'sepa_debit',
      sepa_debit: { iban: 'DE08370400440532013003' },
      billing_details: { name: 'E2E Verzögert', email: EMAIL },
    });
    const donor = createDonor();
    const { subscriptionId, intentId } = await donor.start(method.id);
    await stripe.paymentIntents.confirm(intentId, {
      payment_method: method.id,
      return_url: RETURN_URL,
      mandate_data: mandateData,
    });
    expect((await stripe.paymentIntents.retrieve(intentId)).status).toBe('processing');
    const status = await waitFor(
      'Dauerspende aktiv',
      async () => readJson(await donor.manage('GET', subscriptionId)),
      (value) => value.status !== 'incomplete',
    );
    expect(status).toMatchObject({ status: 'active', firstPaymentPending: true });
    // Eine zweite Dauerspende bleibt gesperrt, die laufende wird nicht ersetzt.
    const second = await call(
      'POST',
      '/monthly',
      donation('pm_card_visa', MONTHLY_EXPECTED),
      donor.headers(subscriptionId),
    );
    expect(second.status).toBe(409);
    const canceled = await readJson(await donor.manage('DELETE', subscriptionId));
    expect(canceled).toMatchObject({ status: 'active', cancelAtPeriodEnd: true });
    await stripe.subscriptions.cancel(subscriptionId);
  });

  const clockKey = process.env.E2E_STRIPE_SECRET_KEY ?? '';
  it.skipIf(!clockKey)('Folgemonat: auch die zweite Abbuchung bekommt eine Quittung und die Herkunft', async () => {
    if (!/^(sk|rk)_test_/.test(clockKey)) throw new Error('E2E_STRIPE_SECRET_KEY muss ein Testschlüssel sein');
    const setup = createStripeClient(clockKey);
    // Test clocks only work with customers created for them, so this subscription is set up directly.
    const clock = await setup.testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000) });
    try {
      const customer = await setup.customers.create({
        email: EMAIL,
        test_clock: clock.id,
        payment_method: 'pm_card_visa',
        invoice_settings: { default_payment_method: 'pm_card_visa' },
        metadata: { source: 'democracy-app', kind: 'monthly' },
      });
      const subscription = await setup.subscriptions.create({
        customer: customer.id,
        items: [
          {
            price_data: {
              currency: 'eur',
              product: config.stripe.donationProductId as string,
              unit_amount: 1049,
              recurring: { interval: 'month' },
            },
          },
        ],
        metadata: { source: 'democracy-app', interval: 'monthly', base_amount: '1000', cover_fees: 'true' },
      });

      await setup.testHelpers.testClocks.advance(clock.id, {
        frozen_time: subscription.items.data[0].current_period_end + 2 * 60 * 60,
      });
      const invoice = await paidInvoice(subscription.id, 'subscription_cycle');
      expect(await readJson(await deliverWebhook('invoice.paid', invoice))).toEqual({ received: true });
      const charge = await chargeOf(invoice);
      expect(charge.receipt_email).toBe(EMAIL);
      expect(charge.amount).toBe(1049);
    } finally {
      // Deletes the clock together with its customer and subscription.
      await waitFor(
        'Testuhr bereit',
        () => setup.testHelpers.testClocks.retrieve(clock.id),
        (value) => value.status !== 'advancing',
      );
      await setup.testHelpers.testClocks.del(clock.id);
    }
  });
});
