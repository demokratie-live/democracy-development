import { afterEach, describe, it, expect, vi } from 'vitest';
import type Stripe from 'stripe';
import { createOneTimeHandlers } from '../handlers/oneTime';
import { createStripeClient } from '../stripe';
import { buildDeps, captureOutput, startServer, TEST_WEBHOOK_SECRET, testDonor } from './helpers';

const EMAIL = 'erika.mustermann@example.org';
const NAME = 'Erika Mustermann';
const CLIENT_IP = '198.51.100.23';

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
});

describe('Datensparsame Logs', () => {
  it('schreibt bei Spende, Fehlern und Webhook weder IP noch E-Mail noch Namen ins Log', async () => {
    const stripe = {
      customers: {
        list: vi.fn(async () => ({ data: [] })),
        create: vi.fn(async () => ({ id: 'cus_1' })),
      },
      paymentIntents: {
        create: vi
          .fn()
          .mockResolvedValueOnce({ id: 'pi_1', client_secret: 'pi_1_secret_x' })
          .mockRejectedValueOnce({ type: 'StripeCardError', code: 'card_declined', message: `Karte von ${NAME}` }),
      },
      webhooks: createStripeClient('rk_test_dummy').webhooks,
    };
    const output = captureOutput();
    const server = await startServer(
      buildDeps({ stripe: stripe as unknown as Stripe, webhookHandlers: createOneTimeHandlers() }),
    );
    cleanup = async () => {
      await server.close();
      output.restore();
    };

    const donate = (key: string, body: unknown) =>
      fetch(`${server.url}/one-time`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': key, 'x-forwarded-for': CLIENT_IP },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    const body = {
      amountCents: 1000,
      email: EMAIL,
      paymentMethodId: 'pm_1',
      platform: 'android',
      name: NAME,
      expectedChargedAmountCents: 1000,
    };

    expect((await donate('3f2504e0-4f89-41d3-9a0c-0305e82c3301', body)).status).toBe(200);
    expect((await donate('3f2504e0-4f89-41d3-9a0c-0305e82c3302', body)).status).toBe(502);
    expect((await donate('3f2504e0-4f89-41d3-9a0c-0305e82c3303', `{"email":"${EMAIL}"`)).status).toBe(400);
    await fetch(`${server.url}/gibt-es-nicht?email=${EMAIL}`, { headers: { 'x-forwarded-for': CLIENT_IP } });

    const payload = JSON.stringify({
      id: 'evt_1',
      object: 'event',
      type: 'payment_intent.succeeded',
      api_version: '2026-10-28.endive',
      data: {
        object: {
          id: 'pi_1',
          receipt_email: EMAIL,
          metadata: { source: 'democracy-app', interval: 'one_time' },
          shipping: { name: NAME },
        },
      },
    });
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: TEST_WEBHOOK_SECRET });
    await fetch(`${server.url}/stripe-webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': header, 'x-forwarded-for': CLIENT_IP },
      body: payload,
    });

    const log = output.text();
    expect(log).toContain('Einzelspende angelegt');
    expect(log).toContain('pi_1');
    expect(log).toContain('card_declined');
    expect(log).not.toContain(CLIENT_IP);
    expect(log).not.toContain('127.0.0.1');
    expect(log).not.toContain(EMAIL);
    expect(log).not.toContain('Erika');
  });

  it('schreibt beim Anlegen und Verwalten einer Dauerspende weder E-Mail noch Spender-Schlüssel ins Log', async () => {
    const donor = testDonor(3, 'sub_1');
    const own = {
      id: 'sub_1',
      status: 'active',
      customer: 'cus_1',
      metadata: { source: 'democracy-app', interval: 'monthly', key_hash: donor.keyHash },
      items: { data: [] },
    };
    const stripe = {
      customers: { create: vi.fn(async () => ({ id: 'cus_1' })) },
      subscriptions: {
        create: vi.fn(async () => ({
          ...own,
          latest_invoice: { confirmation_secret: { client_secret: 'pi_1_secret_x' } },
        })),
        retrieve: vi
          .fn()
          .mockResolvedValueOnce(own)
          .mockRejectedValueOnce({ type: 'StripeAPIError', message: `Abo von ${EMAIL}` }),
        update: vi.fn(async () => own),
      },
    };
    const output = captureOutput();
    const server = await startServer(buildDeps({ stripe: stripe as unknown as Stripe }));
    cleanup = async () => {
      await server.close();
      output.restore();
    };

    const created = await fetch(`${server.url}/monthly`, {
      method: 'POST',
      headers: {
        ...testDonor(3).headers,
        'content-type': 'application/json',
        'idempotency-key': '3f2504e0-4f89-41d3-9a0c-0305e82c3304',
        'x-forwarded-for': CLIENT_IP,
      },
      body: JSON.stringify({
        amountCents: 1000,
        email: EMAIL,
        paymentMethodId: 'pm_1',
        platform: 'ios',
        expectedChargedAmountCents: 1000,
      }),
    });
    expect(created.status).toBe(200);
    expect((await fetch(`${server.url}/monthly`, { method: 'DELETE', headers: donor.headers })).status).toBe(200);
    expect((await fetch(`${server.url}/monthly`, { headers: donor.headers })).status).toBe(502);

    const log = output.text();
    expect(log).toContain('Dauerspende angelegt');
    expect(log).toContain('Dauerspende verwalten fehlgeschlagen');
    for (const secret of [EMAIL, CLIENT_IP, donor.key, donor.keyHash]) expect(log).not.toContain(secret);
  });
});
