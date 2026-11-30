import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import type Stripe from 'stripe';
import { loadDonationConfig } from '../config';
import { createMemoryEventStore } from '../eventStore';
import { createAccountAlertHandlers } from '../handlers/accountAlerts';
import { createOneTimeHandlers } from '../handlers/oneTime';
import { createStripeClient, STRIPE_API_VERSION } from '../stripe';
import { readJson, startServer } from '../__tests__/helpers';

/**
 * End-to-end run against the Stripe test environment: creates real one-time donations (card and
 * SEPA) through the service, confirms them like the app would and feeds the resulting
 * PaymentIntents back as signed webhook events.
 *
 *   STRIPE_SECRET_KEY=sk_test_… STRIPE_PUBLISHABLE_KEY=pk_test_… \
 *   STRIPE_PAYMENT_METHOD_CONFIGURATION_ID=pmc_… pnpm test:e2e
 *
 * Needs a test secret key that may create PaymentMethods (the restricted key of the service may not).
 */
const secretKey = process.env.STRIPE_SECRET_KEY ?? '';
if (!/^(sk|rk)_test_/.test(secretKey)) {
  throw new Error('E2E braucht STRIPE_SECRET_KEY im Testmodus (sk_test_…); Live-Schlüssel werden nie verwendet');
}

const WEBHOOK_SECRET = 'whsec_e2e_local';
// The app's payment sheet supplies its own return URL; a server-side confirm needs one as well.
const RETURN_URL = 'https://example.org/e2e-return';
const EMAIL = 'e2e-spende@example.org';

const config = loadDonationConfig({
  ...process.env,
  DONATIONS_ENABLED: 'true',
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
});
const stripe = createStripeClient(secretKey);
let server: Awaited<ReturnType<typeof startServer>>;

beforeAll(async () => {
  server = await startServer({
    config,
    stripe,
    eventStore: createMemoryEventStore(),
    webhookHandlers: { ...createOneTimeHandlers(), ...createAccountAlertHandlers({ stripe }) },
  });
});
afterAll(async () => server?.close());

const donate = async (paymentMethodId: string) => {
  const response = await fetch(`${server.url}/one-time`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: JSON.stringify({
      amountCents: 1000,
      coverFees: true,
      expectedChargedAmountCents: 1041,
      email: EMAIL,
      paymentMethodId,
      platform: 'ios',
      appVersion: '0.0.0',
    }),
  });
  expect(response.status).toBe(200);
  return readJson(response) as Promise<{ clientSecret: string; paymentIntentId: string; chargedAmountCents: number }>;
};

const waitForStatus = async (id: string, status: Stripe.PaymentIntent.Status) => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const intent = await stripe.paymentIntents.retrieve(id);
    if (intent.status === status) return intent;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`PaymentIntent ${id} erreicht ${status} nicht`);
};

const deliverWebhook = (intent: Stripe.PaymentIntent, eventId: string) => {
  const payload = JSON.stringify({
    id: eventId,
    object: 'event',
    type: 'payment_intent.succeeded',
    api_version: STRIPE_API_VERSION,
    created: Math.floor(Date.now() / 1000),
    data: { object: intent },
  });
  return fetch(`${server.url}/stripe-webhook`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET }),
    },
    body: payload,
  });
};

const expectOwnIntent = (intent: Stripe.PaymentIntent) => {
  expect(intent.amount).toBe(1041);
  expect(intent.currency).toBe('eur');
  expect(intent.receipt_email).toBe(EMAIL);
  expect(intent.metadata).toMatchObject({ source: 'democracy-app', interval: 'one_time', base_amount: '1000' });
};

describe('E2E gegen Stripe (Testmodus)', () => {
  it('Karte: anlegen, bestätigen, Webhook genau einmal verarbeiten', async () => {
    const { paymentIntentId, chargedAmountCents } = await donate('pm_card_visa');
    expect(chargedAmountCents).toBe(1041);

    await stripe.paymentIntents.confirm(paymentIntentId, { return_url: RETURN_URL });
    const intent = await waitForStatus(paymentIntentId, 'succeeded');
    expectOwnIntent(intent);

    const eventId = `evt_e2e_${randomUUID()}`;
    expect(await readJson(await deliverWebhook(intent, eventId))).toEqual({ received: true });
    expect(await readJson(await deliverWebhook(intent, eventId))).toEqual({ received: true, duplicate: true });
  });

  it('SEPA-Lastschrift: anlegen, mit Mandat bestätigen, Eingang abwarten', async () => {
    const method = await stripe.paymentMethods.create({
      type: 'sepa_debit',
      sepa_debit: { iban: 'DE89370400440532013000' },
      billing_details: { name: 'E2E Test', email: EMAIL },
    });
    const { paymentIntentId } = await donate(method.id);

    await stripe.paymentIntents.confirm(paymentIntentId, {
      return_url: RETURN_URL,
      mandate_data: {
        customer_acceptance: { type: 'online', online: { ip_address: '192.0.2.1', user_agent: 'donations-e2e' } },
      },
    });
    const intent = await waitForStatus(paymentIntentId, 'succeeded');
    expectOwnIntent(intent);

    // A one-time SEPA donation uses a single-use mandate; its end raises no treasurer notice.
    const charge = await stripe.charges.retrieve(String(intent.latest_charge));
    const mandateId = charge.payment_method_details?.sepa_debit?.mandate;
    expect(mandateId).toBeTruthy();
    expect((await stripe.mandates.retrieve(String(mandateId))).type).toBe('single_use');

    const response = await deliverWebhook(intent, `evt_e2e_${randomUUID()}`);
    expect(await readJson(response)).toEqual({ received: true });
  });
});
