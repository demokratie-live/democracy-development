import type Stripe from 'stripe';

export const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null);

/** Stripe timestamp (seconds) as ISO 8601. */
export const isoDate = (seconds: number | null | undefined): string | null =>
  seconds ? new Date(seconds * 1000).toISOString() : null;

/**
 * An unpaid (`incomplete`) subscription whose first payment is still on its way – e.g. a direct debit
 * in `processing`, or a confirmation that Stripe has not yet applied. Cancelling or replacing it now
 * would let the payment go through for a dead subscription, and the donor would pay twice.
 */
export const firstPaymentInFlight = async (stripe: Stripe, subscription: Stripe.Subscription): Promise<boolean> => {
  if (subscription.status !== 'incomplete') return false;
  const invoiceId = idOf(subscription.latest_invoice as string | Stripe.Invoice | null);
  if (!invoiceId) return false;
  const payments = await stripe.invoicePayments.list({
    invoice: invoiceId,
    limit: 1,
    expand: ['data.payment.payment_intent'],
  });
  const intent = payments.data[0]?.payment?.payment_intent;
  if (!intent) return false;
  if (typeof intent === 'string') return true; // not expanded: unknown, so do not cancel
  return !['requires_payment_method', 'requires_confirmation', 'requires_action', 'canceled'].includes(intent.status);
};

/** Cancelled, but still running until the end of the paid period (app or customer portal). */
export const isScheduledToEnd = (subscription: Stripe.Subscription): boolean =>
  subscription.cancel_at_period_end || Boolean(subscription.cancel_at);
