import type Stripe from 'stripe';
import { DONATION_SOURCE } from './constants';
import { DonationError } from './errors';

/**
 * Looks up the donor by e-mail among the customers this service created for one-time donations,
 * or creates one. Customers from other sources (e.g. DonorBox) are never reused.
 */
export const findOrCreateDonor = async (stripe: Stripe, email: string, idempotencyKey: string): Promise<string> => {
  const existing = await stripe.customers.list({ email, limit: 10 });
  const own = existing.data.find(
    (customer) => customer.metadata?.source === DONATION_SOURCE && customer.metadata?.kind === 'one_time',
  );
  if (own) return own.id;

  const created = await stripe.customers.create(
    { email, preferred_locales: ['de'], metadata: { source: DONATION_SOURCE, kind: 'one_time' } },
    { idempotencyKey: `${idempotencyKey}:customer` },
  );
  return created.id;
};

type StripeLikeError = { type?: string; code?: string; param?: string };

const PAYMENT_METHOD_REJECTED = new Set([
  'payment_intent_incompatible_payment_method',
  'payment_method_not_available',
  'payment_method_unactivated',
  'payment_method_unsupported_type',
]);

/** Maps Stripe errors to the error format of the donations API. */
export const toDonationError = (error: unknown): DonationError => {
  if (error instanceof DonationError) return error;
  const { type, code, param } = (error ?? {}) as StripeLikeError;
  if (type === 'StripeIdempotencyError') return new DonationError('idempotency_conflict');
  if (type === 'StripeInvalidRequestError') {
    if (code === 'resource_missing' && param === 'payment_method') return new DonationError('invalid_payment_method');
    if (param === 'payment_method' || (code && PAYMENT_METHOD_REJECTED.has(code))) {
      return new DonationError('payment_method_not_allowed');
    }
  }
  return new DonationError('stripe_error');
};

/** Stripe error code for logs (never messages, they may contain personal data). */
export const stripeErrorCode = (error: unknown): string => {
  const { type, code } = (error ?? {}) as StripeLikeError;
  return code ?? type ?? 'unknown';
};
