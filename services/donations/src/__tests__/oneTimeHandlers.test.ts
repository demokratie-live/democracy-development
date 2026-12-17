import { afterEach, describe, it, expect, vi } from 'vitest';
import type Stripe from 'stripe';
import { createOneTimeHandlers } from '../handlers/oneTime';
import { donationLog } from '../log';

const intent = (overrides: Record<string, unknown> = {}) => ({
  id: 'pi_1',
  object: 'payment_intent',
  amount: 1041,
  receipt_email: 'spender@example.org',
  metadata: { source: 'democracy-app', interval: 'one_time', base_amount: '1000', cover_fees: 'true' },
  last_payment_error: null,
  ...overrides,
});

const event = (type: string, object: Record<string, unknown>) =>
  ({ id: 'evt_1', type, created: 1763550000, data: { object } }) as unknown as Stripe.Event;

const setup = () => ({
  info: vi.spyOn(donationLog, 'info').mockImplementation(() => undefined),
  warn: vi.spyOn(donationLog, 'warn').mockImplementation(() => undefined),
  handlers: createOneTimeHandlers(),
});

afterEach(() => vi.restoreAllMocks());

describe('Webhook-Handler Einzelspende', () => {
  it('protokolliert eine erfolgreiche Zahlung nur mit Stripe-IDs', async () => {
    const { handlers, info } = setup();
    await handlers['payment_intent.succeeded']!(event('payment_intent.succeeded', intent()));
    expect(info).toHaveBeenCalledWith('Einzelspende eingegangen', { stripeId: 'pi_1', eventId: 'evt_1' });
  });

  it('vermerkt, wenn mangels E-Mail keine Quittung verschickt wird', async () => {
    const { handlers, info } = setup();
    await handlers['payment_intent.succeeded']!(event('payment_intent.succeeded', intent({ receipt_email: null })));
    expect(info).toHaveBeenCalledWith(expect.stringContaining('keine Quittung'), expect.anything());
  });

  it('ignoriert Zahlungen anderer Intervalle', async () => {
    const { handlers, info } = setup();
    await handlers['payment_intent.succeeded']!(
      event('payment_intent.succeeded', intent({ metadata: { source: 'democracy-app', interval: 'monthly' } })),
    );
    expect(info).not.toHaveBeenCalled();
  });

  it('meldet nur gescheiterte Lastschriften, keine abgelehnten Karten', async () => {
    const card = setup();
    await card.handlers['payment_intent.payment_failed']!(
      event('payment_intent.payment_failed', intent({ last_payment_error: { payment_method: { type: 'card' } } })),
    );
    expect(card.warn).not.toHaveBeenCalled();

    await card.handlers['payment_intent.payment_failed']!(
      event(
        'payment_intent.payment_failed',
        intent({ last_payment_error: { code: 'insufficient_funds', payment_method: { type: 'sepa_debit' } } }),
      ),
    );
    expect(card.warn).toHaveBeenCalledWith('Lastschrift einer Einzelspende gescheitert', {
      stripeId: 'pi_1',
      eventId: 'evt_1',
      code: 'insufficient_funds',
    });
  });
});
