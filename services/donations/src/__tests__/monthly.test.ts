import { afterEach, describe, it, expect, vi } from 'vitest';
import type Stripe from 'stripe';
import { buildDeps, readJson, startServer, testDonor } from './helpers';

const IDEMPOTENCY_KEY = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const PERIOD_END = 1_798_761_600; // 2027-01-01T00:00:00Z
const newDonor = testDonor(9);
const knownDonor = testDonor(9, 'sub_old');

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const ownMetadata = { source: 'democracy-app', interval: 'monthly', key_hash: newDonor.keyHash };

const fakeStripe = (current: Record<string, unknown> = {}, siblings: Record<string, unknown>[] = []) => ({
  customers: {
    list: vi.fn(),
    create: vi.fn(async () => ({ id: 'cus_new' })),
    update: vi.fn(async (id: string) => ({ id })),
  },
  invoicePayments: {
    list: vi.fn(async (_params: Record<string, unknown>) => ({ data: [] as unknown[] })),
  },
  subscriptions: {
    retrieve: vi.fn(async (id: string) => ({
      id,
      customer: 'cus_old',
      status: 'active',
      metadata: ownMetadata,
      cancel_at_period_end: false,
      cancel_at: null,
      ...current,
    })),
    cancel: vi.fn(async (id: string) => ({ id, status: 'canceled' })),
    list: vi.fn(async (_params: Record<string, unknown>) => ({ data: siblings })),
    create: vi.fn(async (_params: Record<string, unknown>, _options: unknown) => ({
      id: 'sub_new',
      status: 'incomplete',
      items: { data: [{ current_period_end: PERIOD_END }] },
      latest_invoice: { id: 'in_1', confirmation_secret: { client_secret: 'pi_inv_secret_xyz' } },
    })),
  },
});

const body = {
  amountCents: 500,
  coverFees: true,
  email: 'pate@example.org',
  paymentMethodId: 'pm_123',
  platform: 'android',
  appVersion: '1.6.0',
  expectedChargedAmountCents: 539,
};

const start = async (stripe: ReturnType<typeof fakeStripe>) => {
  const server = await startServer(buildDeps({ stripe: stripe as unknown as Stripe }));
  close = server.close;
  return (requestBody: Record<string, unknown> = body, headers: Record<string, string> = newDonor.headers) =>
    fetch(`${server.url}/monthly`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': IDEMPOTENCY_KEY, ...headers },
      body: JSON.stringify(requestBody),
    });
};

const expectError = async (response: Response, status: number, code: string) => {
  expect(response.status).toBe(status);
  expect((await readJson(response)).error.code).toBe(code);
};

describe('POST /donations/v1/monthly', () => {
  it('legt Customer und Subscription an und hinterlegt nur den Hash des Schlüssels', async () => {
    const stripe = fakeStripe();
    const post = await start(stripe);

    const response = await post();
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({
      clientSecret: 'pi_inv_secret_xyz',
      subscriptionId: 'sub_new',
      chargedAmountCents: 539,
      currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    });

    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
    // Never adopt an existing customer by e-mail: the address is unconfirmed.
    expect(stripe.customers.list).not.toHaveBeenCalled();
    expect(stripe.customers.create).toHaveBeenCalledWith(
      {
        email: 'pate@example.org',
        preferred_locales: ['de'],
        metadata: { source: 'democracy-app', kind: 'monthly' },
      },
      { idempotencyKey: `${IDEMPOTENCY_KEY}:customer` },
    );
    expect(stripe.subscriptions.create).toHaveBeenCalledWith(
      {
        customer: 'cus_new',
        items: [
          {
            price_data: { currency: 'eur', product: 'prod_test', unit_amount: 539, recurring: { interval: 'month' } },
          },
        ],
        payment_behavior: 'default_incomplete',
        payment_settings: { save_default_payment_method: 'on_subscription' },
        description: 'Monatliche Spende an DEMOCRACY Deutschland e.V.',
        metadata: {
          ...ownMetadata,
          base_amount: '500',
          cover_fees: 'true',
          platform: 'android',
          app_version: '1.6.0',
        },
        expand: ['latest_invoice.confirmation_secret'],
      },
      { idempotencyKey: `${IDEMPOTENCY_KEY}:subscription` },
    );
    const sentToStripe = JSON.stringify([stripe.customers.create.mock.calls, stripe.subscriptions.create.mock.calls]);
    expect(sentToStripe).not.toContain(newDonor.key);
  });

  it('prüft Schlüssel, E-Mail, Idempotency-Key und angezeigten Betrag, bevor Stripe gefragt wird', async () => {
    const stripe = fakeStripe();
    const post = await start(stripe);

    await expectError(await post(body, { authorization: '' }), 401, 'invalid_donor_key');
    await expectError(await post(body, { authorization: 'DonorKey kurz' }), 401, 'invalid_donor_key');
    await expectError(
      await post(body, { ...newDonor.headers, 'donation-subscription': 'cus_1' }),
      400,
      'invalid_request',
    );
    await expectError(await post({ ...body, email: '' }), 400, 'email_required');
    await expectError(
      await post(body, { ...newDonor.headers, 'idempotency-key': 'x' }),
      400,
      'invalid_idempotency_key',
    );
    await expectError(await post({ ...body, expectedChargedAmountCents: 538 }), 409, 'amount_changed');

    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(stripe.customers.create).not.toHaveBeenCalled();
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it.each(['active', 'past_due', 'unpaid', 'paused', 'trialing'])(
    'sperrt eine zweite Dauerspende, solange die bestehende %s ist',
    async (status) => {
      const stripe = fakeStripe({ status });
      const post = await start(stripe);

      await expectError(await post(body, knownDonor.headers), 409, 'subscription_exists');
      expect(stripe.subscriptions.create).not.toHaveBeenCalled();
      expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
      expect(stripe.customers.update).not.toHaveBeenCalled();
    },
  );

  it('ersetzt eine unbezahlte Dauerspende nicht, solange ihre erste Zahlung läuft', async () => {
    const stripe = fakeStripe({ status: 'incomplete', latest_invoice: 'in_old' });
    stripe.invoicePayments.list.mockResolvedValueOnce({
      data: [{ payment: { payment_intent: { status: 'processing' } } }],
    });
    await expectError(await (await start(stripe))(body, knownDonor.headers), 409, 'payment_in_progress');
    expect(stripe.invoicePayments.list).toHaveBeenCalledWith(expect.objectContaining({ invoice: 'in_old' }));
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('sperrt eine zweite, wenn mit demselben Schlüssel schon eine andere läuft (veraltete Abo-Nummer)', async () => {
    const stripe = fakeStripe({ status: 'canceled' }, [
      { id: 'sub_old', status: 'canceled', metadata: ownMetadata, cancel_at_period_end: false, cancel_at: null },
      { id: 'sub_newer', status: 'active', metadata: ownMetadata, cancel_at_period_end: false, cancel_at: null },
    ]);
    await expectError(await (await start(stripe))(body, knownDonor.headers), 409, 'subscription_exists');
    expect(stripe.subscriptions.list).toHaveBeenCalledWith(expect.objectContaining({ customer: 'cus_old' }));
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('meldet einen Fehler, wenn die gekündigte alte nicht sofort beendet werden kann', async () => {
    const stripe = fakeStripe({ cancel_at_period_end: true });
    stripe.subscriptions.cancel.mockRejectedValueOnce({ type: 'StripeConnectionError' });
    await expectError(await (await start(stripe))(body, knownDonor.headers), 502, 'stripe_error');
  });

  it('ersetzt eine unbezahlte Dauerspende und behält den Customer, mit neuer E-Mail-Adresse', async () => {
    const stripe = fakeStripe({ status: 'incomplete' });
    const post = await start(stripe);

    expect((await post({ ...body, email: 'neu@example.org' }, knownDonor.headers)).status).toBe(200);
    expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_old');
    expect(stripe.customers.create).not.toHaveBeenCalled();
    expect(stripe.customers.update).toHaveBeenCalledWith(
      'cus_old',
      { email: 'neu@example.org' },
      { idempotencyKey: `${IDEMPOTENCY_KEY}:customer-email` },
    );
    expect(stripe.subscriptions.create.mock.calls[0][0]).toMatchObject({ customer: 'cus_old' });
  });

  it.each([{ cancel_at_period_end: true }, { cancel_at: PERIOD_END }])(
    'beendet eine schon gekündigte, noch laufende Dauerspende erst, wenn die neue angelegt ist (%o)',
    async (scheduled) => {
      const stripe = fakeStripe(scheduled);
      const post = await start(stripe);

      expect((await post(body, knownDonor.headers)).status).toBe(200);
      expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_old');
      expect(stripe.subscriptions.cancel.mock.invocationCallOrder[0]).toBeGreaterThan(
        stripe.subscriptions.create.mock.invocationCallOrder[0],
      );
    },
  );

  it('behält die gekündigte Dauerspende, wenn die neue nicht angelegt werden kann', async () => {
    const stripe = fakeStripe({ cancel_at_period_end: true });
    stripe.subscriptions.create.mockRejectedValueOnce({ type: 'StripeAPIError' });
    const post = await start(stripe);

    await expectError(await post(body, knownDonor.headers), 502, 'stripe_error');
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
  });

  it.each(['canceled', 'incomplete_expired'])(
    'erlaubt nach einer beendeten Dauerspende (%s) eine neue',
    async (status) => {
      const stripe = fakeStripe({ status });
      const post = await start(stripe);

      expect((await post(body, knownDonor.headers)).status).toBe(200);
      expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
      expect(stripe.subscriptions.create.mock.calls[0][0]).toMatchObject({ customer: 'cus_old' });
    },
  );

  it('legt einen neuen Customer an, wenn der bisherige bei Stripe gelöscht wurde', async () => {
    const stripe = fakeStripe({ status: 'canceled' });
    stripe.customers.update.mockRejectedValueOnce({ code: 'resource_missing' });
    const post = await start(stripe);

    expect((await post(body, knownDonor.headers)).status).toBe(200);
    expect(stripe.subscriptions.create.mock.calls[0][0]).toMatchObject({ customer: 'cus_new' });
  });

  it('rührt fremde Dauerspenden nicht an: falscher Schlüssel zählt als neue Spender:in', async () => {
    const stripe = fakeStripe({ status: 'incomplete' });
    const post = await start(stripe);

    const stranger = testDonor(1, 'sub_old');
    expect((await post(body, stranger.headers)).status).toBe(200);
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
    expect(stripe.customers.update).not.toHaveBeenCalled();
    expect(stripe.subscriptions.create.mock.calls[0][0]).toMatchObject({ customer: 'cus_new' });
  });

  it('legt nichts an, wenn der Stand der bestehenden Dauerspende nicht abrufbar ist', async () => {
    const stripe = fakeStripe();
    stripe.subscriptions.retrieve.mockRejectedValueOnce({ type: 'StripeConnectionError' });
    const post = await start(stripe);

    await expectError(await post(body, knownDonor.headers), 502, 'stripe_error');
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('meldet eine Subscription ohne client_secret als stripe_error', async () => {
    const stripe = fakeStripe();
    stripe.subscriptions.create.mockResolvedValueOnce({
      id: 'sub_new',
      status: 'incomplete',
      items: { data: [] },
      latest_invoice: null,
    } as never);
    const post = await start(stripe);
    await expectError(await post(), 502, 'stripe_error');
  });
});

describe('POST /donations/v1/monthly: ersetzen, Geschwister, Wiederholungen', () => {
  const sibling = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    status: 'active',
    metadata: ownMetadata,
    cancel_at_period_end: false,
    cancel_at: null,
    ...overrides,
  });
  const intent = (status: string) => ({ data: [{ payment: { payment_intent: { status } } }] });

  it('fragt nur nicht gekündigte Dauerspenden des Customers ab', async () => {
    const stripe = fakeStripe({ status: 'canceled' });
    expect((await (await start(stripe))(body, knownDonor.headers)).status).toBe(200);
    expect(stripe.subscriptions.list).toHaveBeenCalledWith({ customer: 'cus_old', limit: 100 });
  });

  it('legt nach einem bei Stripe gelöschten Customer eine neue an, auch wenn die Liste ihn nicht kennt', async () => {
    const stripe = fakeStripe({ status: 'canceled' });
    stripe.subscriptions.list.mockRejectedValueOnce({ code: 'resource_missing' });
    stripe.customers.update.mockRejectedValueOnce({ code: 'resource_missing' });
    expect((await (await start(stripe))(body, knownDonor.headers)).status).toBe(200);
    expect(stripe.subscriptions.create.mock.calls[0][0]).toMatchObject({ customer: 'cus_new' });
  });

  it('meldet andere Fehler der Liste als stripe_error und legt nichts an', async () => {
    const stripe = fakeStripe({ status: 'canceled' });
    stripe.subscriptions.list.mockRejectedValueOnce({ type: 'StripeConnectionError' });
    await expectError(await (await start(stripe))(body, knownDonor.headers), 502, 'stripe_error');
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('lässt sich nicht von Dauerspenden mit anderem Schlüssel, anderer Herkunft oder ohne Abbuchung sperren', async () => {
    const stripe = fakeStripe({ status: 'canceled' }, [
      sibling('sub_foreign', { metadata: { ...ownMetadata, key_hash: testDonor(1).keyHash } }),
      sibling('sub_donorbox', { metadata: { ...ownMetadata, source: 'donorbox' } }),
      sibling('sub_unpaid', { status: 'incomplete' }),
      sibling('sub_expired', { status: 'incomplete_expired' }),
    ]);
    expect((await (await start(stripe))(body, knownDonor.headers)).status).toBe(200);
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
  });

  it('beendet eine gekündigte, noch laufende mit demselben Schlüssel, nachdem die neue angelegt ist', async () => {
    const stripe = fakeStripe({ status: 'canceled' }, [sibling('sub_scheduled', { cancel_at_period_end: true })]);
    expect((await (await start(stripe))(body, knownDonor.headers)).status).toBe(200);
    expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_scheduled');
    expect(stripe.subscriptions.cancel.mock.invocationCallOrder[0]).toBeGreaterThan(
      stripe.subscriptions.create.mock.invocationCallOrder[0],
    );
  });

  it('wertet einen Abbruch als erledigt, wenn die alte Dauerspende danach beendet ist', async () => {
    const stripe = fakeStripe({ cancel_at_period_end: true });
    stripe.subscriptions.cancel.mockRejectedValueOnce({ code: 'resource_missing' });
    stripe.subscriptions.retrieve
      .mockImplementationOnce(async (id: string) => ({
        id,
        customer: 'cus_old',
        status: 'active',
        metadata: ownMetadata,
        cancel_at_period_end: true,
        cancel_at: null,
      }))
      .mockImplementationOnce(async (id: string) => ({ id, status: 'canceled' }) as never);
    expect((await (await start(stripe))(body, knownDonor.headers)).status).toBe(200);
  });

  it('beendet nichts, wenn Stripe dieselbe Dauerspende erneut ausliefert (wiederholte Anfrage)', async () => {
    const stripe = fakeStripe({ status: 'incomplete' });
    stripe.subscriptions.create.mockResolvedValueOnce({
      id: 'sub_old',
      status: 'incomplete',
      items: { data: [{ current_period_end: PERIOD_END }] },
      latest_invoice: { id: 'in_1', confirmation_secret: { client_secret: 'pi_inv_secret_xyz' } },
    });
    const response = await (await start(stripe))(body, knownDonor.headers);
    expect(response.status).toBe(200);
    expect((await readJson(response)).subscriptionId).toBe('sub_old');
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
  });

  it('ersetzt eine unbezahlte Dauerspende mit abgelehnter Zahlung, erst nach dem Anlegen', async () => {
    const stripe = fakeStripe({ status: 'incomplete', latest_invoice: 'in_old' });
    stripe.invoicePayments.list.mockResolvedValue(intent('requires_payment_method'));
    expect((await (await start(stripe))(body, knownDonor.headers)).status).toBe(200);
    expect(stripe.invoicePayments.list).toHaveBeenCalledWith({
      invoice: 'in_old',
      limit: 1,
      expand: ['data.payment.payment_intent'],
    });
    expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_old');
    expect(stripe.subscriptions.cancel.mock.invocationCallOrder[0]).toBeGreaterThan(
      stripe.subscriptions.create.mock.invocationCallOrder[0],
    );
  });

  it.each(['processing', 'succeeded'])('ersetzt nichts, solange die erste Zahlung %s ist', async (status) => {
    const stripe = fakeStripe({ status: 'incomplete', latest_invoice: 'in_old' });
    stripe.invoicePayments.list.mockResolvedValue(intent(status));
    await expectError(await (await start(stripe))(body, knownDonor.headers), 409, 'payment_in_progress');
    expect(stripe.subscriptions.create).not.toHaveBeenCalled();
  });

  it('sieht eine nicht aufgelöste Zahlung als laufend an', async () => {
    const stripe = fakeStripe({ status: 'incomplete', latest_invoice: 'in_old' });
    stripe.invoicePayments.list.mockResolvedValue({ data: [{ payment: { payment_intent: 'pi_1' } }] });
    await expectError(await (await start(stripe))(body, knownDonor.headers), 409, 'payment_in_progress');
  });

  it('beendet die neue statt der alten, wenn deren Zahlung inzwischen läuft', async () => {
    const stripe = fakeStripe({ status: 'incomplete', latest_invoice: 'in_old' });
    stripe.invoicePayments.list
      .mockResolvedValueOnce(intent('requires_payment_method'))
      .mockResolvedValueOnce(intent('processing'));
    await expectError(await (await start(stripe))(body, knownDonor.headers), 409, 'payment_in_progress');
    expect(stripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
    expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_new');
  });

  it('gibt die neue auch heraus, wenn die unbezahlte alte nicht beendet werden kann (läuft von selbst ab)', async () => {
    const stripe = fakeStripe({ status: 'incomplete' });
    stripe.subscriptions.cancel.mockRejectedValueOnce({ type: 'StripeConnectionError' });
    expect((await (await start(stripe))(body, knownDonor.headers)).status).toBe(200);
  });
});
