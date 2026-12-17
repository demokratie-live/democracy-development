import { afterEach, describe, it, expect, vi } from 'vitest';
import type Stripe from 'stripe';
import { createMonthlyHandlers } from '../handlers/monthly';
import { donationLog } from '../log';

const event = (type: string, object: Record<string, unknown>) =>
  ({ id: 'evt_1', type, data: { object } }) as unknown as Stripe.Event;

const invoice = (overrides: Record<string, unknown> = {}) => ({
  id: 'in_1',
  customer_email: 'pate@example.org',
  parent: {
    subscription_details: { subscription: 'sub_1', metadata: { source: 'democracy-app', interval: 'monthly' } },
  },
  ...overrides,
});

const setup = ({
  charge = { id: 'ch_1', receipt_email: null } as { id: string; receipt_email: string | null } | null,
  payments = [{ payment: { payment_intent: 'pi_1' } }] as unknown[],
} = {}) => {
  const stripe = {
    invoicePayments: { list: vi.fn(async () => ({ data: payments })) },
    paymentIntents: {
      retrieve: vi.fn(async () => ({ id: 'pi_1', latest_charge: charge })),
      update: vi.fn(async () => ({})),
    },
    charges: { update: vi.fn(async () => ({})) },
  };
  const logs = {
    info: vi.spyOn(donationLog, 'info').mockImplementation(() => undefined),
    warn: vi.spyOn(donationLog, 'warn').mockImplementation(() => undefined),
  };
  const handlers = createMonthlyHandlers({ stripe: stripe as unknown as Stripe, organization: 'DEMOCRACY' });
  return { stripe, logs, handlers };
};

afterEach(() => vi.restoreAllMocks());

const metadata = { source: 'democracy-app', interval: 'monthly', subscription: 'sub_1' };

describe('invoice.paid', () => {
  it('trägt E-Mail-Adresse, Verwendungszweck und Herkunft an der Abbuchung ein', async () => {
    const { stripe, handlers } = setup();
    await handlers['invoice.paid']!(event('invoice.paid', invoice()));

    expect(stripe.charges.update).toHaveBeenCalledWith(
      'ch_1',
      { receipt_email: 'pate@example.org', description: 'Monatliche Spende an DEMOCRACY', metadata },
      { idempotencyKey: 'receipt:ch_1' },
    );
    expect(stripe.paymentIntents.update).toHaveBeenCalledWith('pi_1', { metadata });
  });

  it('löst bei doppelter Zustellung keine zweite Quittung aus', async () => {
    const { stripe, handlers } = setup({ charge: { id: 'ch_1', receipt_email: 'pate@example.org' } });
    await handlers['invoice.paid']!(event('invoice.paid', invoice()));
    expect(stripe.charges.update).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.update).toHaveBeenCalled();
  });

  it('gibt Fehler weiter, damit Stripe das Event erneut zustellt', async () => {
    const { stripe, handlers } = setup();
    stripe.charges.update.mockRejectedValueOnce(new Error('Stripe nicht erreichbar'));
    await expect(handlers['invoice.paid']!(event('invoice.paid', invoice()))).rejects.toThrow();

    const noCharge = setup({ charge: null });
    await expect(noCharge.handlers['invoice.paid']!(event('invoice.paid', invoice()))).rejects.toThrow();
  });

  it('kommt ohne E-Mail-Adresse und ohne Zahlung zurecht', async () => {
    const withoutEmail = setup();
    await withoutEmail.handlers['invoice.paid']!(event('invoice.paid', invoice({ customer_email: null })));
    expect(withoutEmail.stripe.charges.update).toHaveBeenCalledWith(
      'ch_1',
      expect.not.objectContaining({ receipt_email: expect.anything() }),
      expect.anything(),
    );

    const byHand = setup({ payments: [{ payment: { type: 'out_of_band_payment' } }] });
    await byHand.handlers['invoice.paid']!(event('invoice.paid', invoice()));
    expect(byHand.stripe.charges.update).not.toHaveBeenCalled();
    expect(byHand.logs.warn).toHaveBeenCalledWith(expect.stringContaining('keine Quittung'), expect.anything());
  });

  it('lässt fremde Rechnungen (DonorBox) unberührt', async () => {
    const { stripe, handlers } = setup();
    await handlers['invoice.paid']!(event('invoice.paid', invoice({ parent: null })));
    expect(stripe.invoicePayments.list).not.toHaveBeenCalled();
  });
});

describe('Hinweise im Log', () => {
  it('vermerkt fehlgeschlagene Abbuchungen und das Ende einer Dauerspende, nur mit Stripe-IDs', async () => {
    const { handlers, logs } = setup();
    await handlers['invoice.payment_failed']!(event('invoice.payment_failed', invoice()));
    expect(logs.warn).toHaveBeenCalledWith('Abbuchung einer Dauerspende fehlgeschlagen', {
      stripeId: 'in_1',
      eventId: 'evt_1',
    });

    await handlers['customer.subscription.deleted']!(
      event('customer.subscription.deleted', { id: 'sub_1', cancellation_details: { reason: 'payment_failed' } }),
    );
    expect(logs.info).toHaveBeenCalledWith('Dauerspende beendet', {
      stripeId: 'sub_1',
      eventId: 'evt_1',
      code: 'payment_failed',
    });
  });
});
