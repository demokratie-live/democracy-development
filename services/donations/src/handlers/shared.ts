import type Stripe from 'stripe';

export const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null);

/** Stripe timestamp (seconds) as ISO 8601. */
export const isoDate = (seconds: number | null | undefined): string | null =>
  seconds ? new Date(seconds * 1000).toISOString() : null;

/** Statuses whose latest invoice may still be collected (first payment or a retry). */
const COLLECTING = new Set<Stripe.Subscription.Status>(['incomplete', 'past_due', 'unpaid']);

/**
 * A payment of the latest invoice is still on its way – e.g. a direct debit in `processing`, or a
 * confirmation that Stripe has not yet applied. This covers the first payment of an unpaid
 * (`incomplete`) subscription and a retry of an overdue one (`past_due`, `unpaid`). Cancelling or
 * replacing the subscription now would let the payment go through anyway, and with a replacement
 * the donor would pay twice.
 */
export const paymentInFlight = async (stripe: Stripe, subscription: Stripe.Subscription): Promise<boolean> => {
  if (!COLLECTING.has(subscription.status)) return false;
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

const ENDED = new Set<Stripe.Subscription.Status>(['canceled', 'incomplete_expired']);

/**
 * Ends a subscription now. An error counts as done when the subscription has ended anyway: stripe-node
 * retries a DELETE after a lost response without an idempotency key, and Stripe then reports the
 * already cancelled subscription as an error; a subscription can also end on its own meanwhile.
 */
export const cancelNow = async (
  stripe: Stripe,
  id: string,
  params?: Stripe.SubscriptionCancelParams,
): Promise<Stripe.Subscription> => {
  try {
    return await (params ? stripe.subscriptions.cancel(id, params) : stripe.subscriptions.cancel(id));
  } catch (error) {
    const latest = await stripe.subscriptions
      .retrieve(id, params?.expand ? { expand: params.expand } : undefined)
      .catch(() => null);
    if (latest && ENDED.has(latest.status)) return latest;
    throw error;
  }
};

/** Cancelled, but still running until the end of the paid period (app or customer portal). */
export const isScheduledToEnd = (subscription: Stripe.Subscription): boolean =>
  subscription.cancel_at_period_end || Boolean(subscription.cancel_at);
