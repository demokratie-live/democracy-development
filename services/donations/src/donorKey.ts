import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type Stripe from 'stripe';
import { DONATION_SOURCE } from './constants';
import { DonationError } from './errors';

/**
 * Access to a monthly donation without a database.
 *
 * The app generates a donor key (32 random bytes), keeps it in the device keychain together with the
 * subscription ID and sends both:
 *
 *   Authorization: DonorKey <base64url, 43 characters>
 *   Donation-Subscription: sub_…
 *
 * Stripe stores only the SHA-256 of the key, in the subscription metadata (`key_hash`). A request may
 * act on a subscription only if this hash matches. Looking a subscription up by ID is immediately
 * consistent, unlike Stripe's search API.
 */

const PREFIX = 'DonorKey ';
const BASE64URL_32_BYTES = /^[A-Za-z0-9_-]{43}$/;
const SUBSCRIPTION_ID = /^sub_[A-Za-z0-9]{1,200}$/;

export interface DonorCredentials {
  keyHash: string;
  subscriptionId: string | null;
}

export const hashDonorKey = (authorization: string | undefined): string => {
  const encoded = authorization?.startsWith(PREFIX) ? authorization.slice(PREFIX.length).trim() : '';
  if (!BASE64URL_32_BYTES.test(encoded)) throw new DonationError('invalid_donor_key');
  return createHash('sha256').update(Buffer.from(encoded, 'base64url')).digest('hex');
};

export const readDonorCredentials = (headers: IncomingHttpHeaders): DonorCredentials => {
  const keyHash = hashDonorKey(headers.authorization);
  const subscriptionId = headers['donation-subscription'];
  if (subscriptionId === undefined || subscriptionId === '') return { keyHash, subscriptionId: null };
  if (typeof subscriptionId !== 'string' || !SUBSCRIPTION_ID.test(subscriptionId)) {
    throw new DonationError('invalid_request');
  }
  return { keyHash, subscriptionId };
};

/** Constant-time comparison of a stored key hash with the one from the request. */
export const sameHash = (stored: string | undefined, given: string): boolean => {
  const left = Buffer.from(stored ?? '', 'utf8');
  const right = Buffer.from(given, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * Returns the subscription the credentials belong to, otherwise `null`. The caller cannot tell an
 * unknown ID from a foreign one (e.g. a DonorBox subscription or another donor's).
 */
export const findOwnSubscription = async (
  stripe: Stripe,
  { keyHash, subscriptionId }: DonorCredentials,
  expand: string[] = [],
): Promise<Stripe.Subscription | null> => {
  if (!subscriptionId) return null;
  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand });
  } catch (error) {
    if ((error as { code?: string })?.code === 'resource_missing') return null;
    throw error;
  }
  const { source, interval, key_hash: storedHash } = subscription.metadata ?? {};
  if (source !== DONATION_SOURCE || interval !== 'monthly') return null;
  return sameHash(storedHash, keyHash) ? subscription : null;
};
