import type Stripe from 'stripe';

export const idOf = (value: string | { id: string } | null | undefined): string | null =>
  typeof value === 'string' ? value : (value?.id ?? null);

/** Stripe timestamp (seconds) as ISO 8601. */
export const isoDate = (seconds: number | null | undefined): string | null =>
  seconds ? new Date(seconds * 1000).toISOString() : null;

/** Cancelled, but still running until the end of the paid period (app or customer portal). */
export const isScheduledToEnd = (subscription: Stripe.Subscription): boolean =>
  subscription.cancel_at_period_end || Boolean(subscription.cancel_at);
