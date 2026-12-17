import { afterEach, describe, it, expect, vi } from 'vitest';
import type Stripe from 'stripe';
import { buildDeps, readJson, startServer, testDonor, testEnv } from './helpers';

const IDEMPOTENCY_KEY = '9b2c7e1a-3f4d-4c5b-8a6e-0d1f2e3a4b5c';
const PERIOD_END = 1_798_761_600; // 2027-01-01T00:00:00Z
const donor = testDonor(5, 'sub_1');

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const subscription = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  status: 'active',
  customer: 'cus_1',
  cancel_at_period_end: false,
  cancel_at: null,
  metadata: {
    source: 'democracy-app',
    interval: 'monthly',
    key_hash: donor.keyHash,
    base_amount: '500',
    cover_fees: 'true',
  },
  items: { data: [{ id: 'si_1', current_period_end: PERIOD_END, price: { unit_amount: 539, product: 'prod_test' } }] },
  default_payment_method: { type: 'sepa_debit', sepa_debit: { last4: '3000' } },
  latest_invoice: { id: 'in_1', status: 'paid', billing_reason: 'subscription_create', created: 1_796_083_200 },
  ...overrides,
});

const fakeStripe = (current = subscription(), lastPaymentError: unknown = null) => ({
  subscriptions: {
    retrieve: vi.fn(async () => current),
    update: vi.fn(async (_id: string, params: Record<string, unknown>) => ({
      ...current,
      ...(params.cancel_at_period_end ? { cancel_at_period_end: true } : {}),
      ...(params.items
        ? {
            items: { data: [{ id: 'si_1', current_period_end: PERIOD_END, price: { unit_amount: 1000 } }] },
            metadata: { ...current.metadata, ...(params.metadata as object) },
          }
        : {}),
    })),
    cancel: vi.fn(async () => ({ ...current, status: 'canceled' })),
  },
  invoicePayments: {
    list: vi.fn(async () => ({ data: [{ payment: { payment_intent: { last_payment_error: lastPaymentError } } }] })),
  },
  billingPortal: { sessions: { create: vi.fn(async () => ({ url: 'https://billing.stripe.com/p/session/test_1' })) } },
});

const start = async (stripe = fakeStripe(), env: Record<string, string> = testEnv) => {
  const server = await startServer(buildDeps({ stripe: stripe as unknown as Stripe }, env));
  close = server.close;
  return (method: string, path = '/monthly', body?: unknown, headers: Record<string, string> = donor.headers) =>
    fetch(`${server.url}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
};

const expectError = async (response: Response, status: number, code: string) => {
  expect(response.status).toBe(status);
  expect((await readJson(response)).error.code).toBe(code);
};

const writeHeaders = { ...donor.headers, 'idempotency-key': IDEMPOTENCY_KEY };

describe('Zugriff auf eine Dauerspende', () => {
  const routes = [
    ['GET', '/monthly'],
    ['PATCH', '/monthly'],
    ['DELETE', '/monthly'],
    ['POST', '/monthly/portal-session'],
  ] as const;

  it.each(routes)('%s %s: falscher Schlüssel, fehlende oder fremde Abo-Nummer ändern nichts', async (method, path) => {
    const stripe = fakeStripe();
    const request = await start(stripe);
    const body =
      method === 'PATCH' ? { amountCents: 1000, coverFees: false, expectedChargedAmountCents: 1000 } : undefined;
    const send = (headers: Record<string, string>) =>
      request(method, path, body, { 'idempotency-key': IDEMPOTENCY_KEY, ...headers });

    await expectError(await send({}), 401, 'invalid_donor_key');
    await expectError(await send(testDonor(5).headers), 404, 'not_found');
    await expectError(await send(testDonor(6, 'sub_1').headers), 404, 'not_found');

    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
    expect(stripe.billingPortal.sessions.create).not.toHaveBeenCalled();
  });

  it('bleibt bei abgeschalteten Spenden erreichbar (Kündigen muss immer gehen)', async () => {
    const request = await start(fakeStripe(), { ...testEnv, DONATIONS_ENABLED: 'false' });
    expect((await request('GET')).status).toBe(200);
    expect((await request('DELETE')).status).toBe(200);
    expect((await request('POST', '/monthly/portal-session')).status).toBe(200);
  });

  it('meldet eine Störung bei Stripe als 502, nicht als „nicht gefunden“', async () => {
    const stripe = fakeStripe();
    stripe.subscriptions.retrieve.mockRejectedValueOnce({ type: 'StripeConnectionError' });
    await expectError(await (await start(stripe))('GET'), 502, 'stripe_error');
  });
});

describe('GET /donations/v1/monthly', () => {
  it('liefert Status, Beträge, nächste Abbuchung und Zahlungsart, nie zwischengespeichert', async () => {
    const response = await (await start())('GET');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await readJson(response)).toEqual({
      status: 'active',
      cancelAtPeriodEnd: false,
      amountCents: 539,
      baseAmountCents: 500,
      coverFees: true,
      currentPeriodEnd: '2027-01-01T00:00:00.000Z',
      paymentMethod: { type: 'sepa_debit', label: 'SEPA-Lastschrift (•••• 3000)' },
      firstPaymentPending: false,
      lastPaymentError: null,
    });
  });

  it('meldet eine noch laufende erste Lastschrift', async () => {
    const current = subscription({
      latest_invoice: { id: 'in_1', status: 'open', billing_reason: 'subscription_create' },
    });
    expect((await readJson(await (await start(fakeStripe(current)))('GET'))).firstPaymentPending).toBe(true);
  });

  it('nennt bei überfälliger Dauerspende den Grund auf Deutsch', async () => {
    const current = subscription({
      status: 'past_due',
      latest_invoice: { id: 'in_2', status: 'open', billing_reason: 'subscription_cycle', created: 1_796_083_200 },
    });
    const error = { code: 'card_declined', decline_code: 'expired_card', message: 'Your card has expired.' };
    const body = await readJson(await (await start(fakeStripe(current, error)))('GET'));
    expect(body.status).toBe('past_due');
    expect(body.lastPaymentError).toEqual({ message: 'Die Karte ist abgelaufen.', at: '2026-12-01T00:00:00.000Z' });
  });
});

describe('PATCH /donations/v1/monthly', () => {
  it('ändert den Betrag ab der nächsten Abbuchung ohne anteilige Verrechnung', async () => {
    const stripe = fakeStripe();
    const request = await start(stripe);
    const response = await request(
      'PATCH',
      '/monthly',
      { amountCents: 1000, coverFees: false, expectedChargedAmountCents: 1000 },
      writeHeaders,
    );
    expect(response.status).toBe(200);
    expect(await readJson(response)).toMatchObject({ amountCents: 1000, baseAmountCents: 1000, coverFees: false });
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub_1',
      {
        items: [
          {
            id: 'si_1',
            price_data: { currency: 'eur', product: 'prod_test', unit_amount: 1000, recurring: { interval: 'month' } },
          },
        ],
        proration_behavior: 'none',
        metadata: { base_amount: '1000', cover_fees: 'false' },
        expand: ['default_payment_method', 'latest_invoice'],
      },
      { idempotencyKey: `${IDEMPOTENCY_KEY}:update` },
    );
  });

  it('lässt einen unveränderten Betrag in Ruhe', async () => {
    const stripe = fakeStripe();
    const request = await start(stripe);
    expect(
      (
        await request(
          'PATCH',
          '/monthly',
          { amountCents: 500, coverFees: true, expectedChargedAmountCents: 539 },
          writeHeaders,
        )
      ).status,
    ).toBe(200);
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it('prüft Betrag, Gebührenwahl, angezeigten Betrag und Idempotency-Key', async () => {
    const stripe = fakeStripe();
    const request = await start(stripe);
    const patch = (body: unknown, headers = writeHeaders as Record<string, string>) =>
      request('PATCH', '/monthly', body, headers);

    await expectError(
      await patch({ amountCents: 100, coverFees: false, expectedChargedAmountCents: 100 }),
      400,
      'amount_out_of_range',
    );
    await expectError(await patch({ amountCents: 1000 }), 400, 'invalid_request');
    await expectError(
      await patch({ amountCents: 1000, coverFees: true, expectedChargedAmountCents: 1000 }),
      409,
      'amount_changed',
    );
    await expectError(
      await patch({ amountCents: 1000, coverFees: false, expectedChargedAmountCents: 1000 }, donor.headers),
      400,
      'invalid_idempotency_key',
    );
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it.each([{ status: 'past_due' }, { cancel_at_period_end: true }, { status: 'canceled' }])(
    'lehnt Änderungen ab, wenn die Dauerspende nicht regulär läuft (%o)',
    async (overrides) => {
      const stripe = fakeStripe(subscription(overrides));
      const request = await start(stripe);
      const response = await request(
        'PATCH',
        '/monthly',
        { amountCents: 1000, coverFees: false, expectedChargedAmountCents: 1000 },
        writeHeaders,
      );
      await expectError(response, 409, 'not_active');
      expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    },
  );
});

describe('DELETE /donations/v1/monthly', () => {
  it('kündigt eine laufende Dauerspende zum Ende des bezahlten Monats', async () => {
    const stripe = fakeStripe();
    const response = await (await start(stripe))('DELETE');
    expect(response.status).toBe(200);
    expect(await readJson(response)).toMatchObject({ status: 'active', cancelAtPeriodEnd: true });
    expect(stripe.subscriptions.update).toHaveBeenCalledWith(
      'sub_1',
      expect.objectContaining({ cancel_at_period_end: true }),
    );
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
  });

  it.each(['incomplete', 'past_due', 'unpaid', 'paused'])('beendet eine Dauerspende in %s sofort', async (status) => {
    const stripe = fakeStripe(subscription({ status, latest_invoice: null }));
    const response = await (await start(stripe))('DELETE');
    expect((await readJson(response)).status).toBe('canceled');
    expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1', expect.anything());
  });

  it.each(['processing', 'succeeded'])(
    'beendet eine unbezahlte Dauerspende nicht, solange die erste Zahlung läuft (%s)',
    async (intentStatus) => {
      const stripe = fakeStripe(subscription({ status: 'incomplete', latest_invoice: { id: 'in_1', status: 'open' } }));
      stripe.invoicePayments.list.mockResolvedValueOnce({
        data: [{ payment: { payment_intent: { status: intentStatus, last_payment_error: null } } }],
      } as never);
      await expectError(await (await start(stripe))('DELETE'), 409, 'payment_in_progress');
      expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
    },
  );

  it('beendet eine unbezahlte Dauerspende, deren Zahlung abgelehnt wurde', async () => {
    const stripe = fakeStripe(subscription({ status: 'incomplete', latest_invoice: { id: 'in_1', status: 'open' } }));
    stripe.invoicePayments.list.mockResolvedValueOnce({
      data: [{ payment: { payment_intent: { status: 'requires_payment_method', last_payment_error: null } } }],
    } as never);
    expect((await readJson(await (await start(stripe))('DELETE'))).status).toBe('canceled');
  });

  it.each(['past_due', 'unpaid'])(
    'beendet eine überfällige (%s) nicht, solange ein Einzugsversuch läuft',
    async (status) => {
      const stripe = fakeStripe(subscription({ status, latest_invoice: { id: 'in_2', status: 'open' } }));
      stripe.invoicePayments.list.mockResolvedValueOnce({
        data: [{ payment: { payment_intent: { status: 'processing', last_payment_error: null } } }],
      } as never);
      await expectError(await (await start(stripe))('DELETE'), 409, 'payment_in_progress');
      expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
    },
  );

  it('meldet Erfolg, wenn der Abbruch scheitert, die Dauerspende aber schon beendet ist', async () => {
    const current = subscription({ status: 'incomplete', latest_invoice: null });
    const stripe = fakeStripe(current);
    stripe.subscriptions.cancel.mockRejectedValueOnce({ code: 'resource_missing' });
    stripe.subscriptions.retrieve
      .mockResolvedValueOnce(current)
      .mockResolvedValueOnce({ ...current, status: 'canceled' });
    const response = await (await start(stripe))('DELETE');
    expect(response.status).toBe(200);
    expect((await readJson(response)).status).toBe('canceled');
  });

  it('meldet einen Fehler, wenn der Abbruch scheitert und die Dauerspende weiterläuft', async () => {
    const stripe = fakeStripe(subscription({ status: 'incomplete', latest_invoice: null }));
    stripe.subscriptions.cancel.mockRejectedValueOnce({ type: 'StripeConnectionError' });
    await expectError(await (await start(stripe))('DELETE'), 502, 'stripe_error');
  });

  it.each([{ cancel_at_period_end: true }, { status: 'canceled' }])('ist wiederholbar (%o)', async (overrides) => {
    const stripe = fakeStripe(subscription(overrides));
    expect((await (await start(stripe))('DELETE')).status).toBe(200);
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
    expect(stripe.subscriptions.cancel).not.toHaveBeenCalled();
  });
});

describe('POST /donations/v1/monthly/portal-session', () => {
  it('öffnet das Kundenportal des eigenen Customers mit Rücksprung über den Dienst', async () => {
    const stripe = fakeStripe();
    const response = await (
      await start(stripe)
    )('POST', '/monthly/portal-session', undefined, {
      ...donor.headers,
      // Weitergeleitete Header ändern die Rücksprung-Adresse nicht (sonst Phishing-Link im Portal)
      'x-forwarded-proto': 'http',
      'x-forwarded-host': 'evil.example',
    });
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ url: 'https://billing.stripe.com/p/session/test_1' });
    expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: 'cus_1',
      configuration: 'bpc_test',
      return_url: 'https://api.example.org/donations/v1/monthly/portal-return',
      locale: 'de',
    });
  });
});

describe('GET /donations/v1/monthly/portal-return', () => {
  it('leitet ohne Zugangsdaten in die App weiter, auch bei abgeschaltetem Dienst', async () => {
    const server = await startServer(
      buildDeps({ stripe: fakeStripe() as unknown as Stripe }, { ...testEnv, DONATIONS_ENABLED: 'false' }),
    );
    close = server.close;
    const response = await fetch(`${server.url}/monthly/portal-return`, { redirect: 'manual' });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('democracy://donate/manage');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
