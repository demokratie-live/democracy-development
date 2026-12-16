import type { DonationConfig } from './config';
import { DonationError } from './errors';

/** Request validation. Every function throws a `DonationError`; inputs are never logged. */

export type Platform = 'ios' | 'android';

export interface AmountRequest {
  amountCents: number;
  coverFees: boolean;
  /** Amount the app displayed (including fees); a mismatch leads to 409 amount_changed. */
  expectedChargedAmountCents: number | null;
}

export interface DonationRequest extends AmountRequest {
  email: string | null;
  paymentMethodId: string;
  platform: Platform;
  appVersion: string | null;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Deliberately pragmatic: one address, one @, domain with a dot, no whitespace. Max. 254 chars (RFC 5321).
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAYMENT_METHOD_ID = /^pm_[A-Za-z0-9_]+$/;
const APP_VERSION = /^\d+\.\d+\.\d+$/;

export const validateAmountCents = (value: unknown, config: DonationConfig): number => {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new DonationError('amount_out_of_range');
  }
  if (value < config.minAmountCents || value > config.maxAmountCents) {
    throw new DonationError('amount_out_of_range');
  }
  return value;
};

export const normalizeEmail = (value: unknown): string | null => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new DonationError('invalid_email');
  const email = value.trim();
  if (email.length > 254 || !EMAIL.test(email)) throw new DonationError('invalid_email');
  return email;
};

export const validatePlatform = (value: unknown): Platform => {
  if (value === 'ios' || value === 'android') return value;
  throw new DonationError('invalid_platform');
};

export const validatePaymentMethodId = (value: unknown): string => {
  if (typeof value === 'string' && value.length <= 255 && PAYMENT_METHOD_ID.test(value)) return value;
  throw new DonationError('invalid_payment_method');
};

export const validateIdempotencyKey = (value: unknown): string => {
  if (typeof value === 'string' && UUID_V4.test(value)) return value.toLowerCase();
  throw new DonationError('invalid_idempotency_key');
};

const normalizeAppVersion = (value: unknown): string | null =>
  typeof value === 'string' && APP_VERSION.test(value) ? value : null;

/**
 * Total amount in cents the app displayed (integer). Required: without it a changed fee rate would be
 * charged without the donor having seen the amount (`amount_changed`).
 */
const validateExpectedAmount = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new DonationError('invalid_request');
  }
  return value;
};

const asObject = (body: unknown): Record<string, unknown> => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new DonationError('invalid_request');
  }
  return body as Record<string, unknown>;
};

const validateAmounts = (input: Record<string, unknown>, config: DonationConfig): AmountRequest => {
  if (input.coverFees !== undefined && typeof input.coverFees !== 'boolean') {
    throw new DonationError('invalid_request');
  }
  return {
    amountCents: validateAmountCents(input.amountCents, config),
    coverFees: input.coverFees === true,
    expectedChargedAmountCents: validateExpectedAmount(input.expectedChargedAmountCents),
  };
};

/** Validates the body of `POST /one-time` and `POST /monthly`. */
export const validateDonationRequest = (body: unknown, config: DonationConfig): DonationRequest => {
  const input = asObject(body);
  return {
    ...validateAmounts(input, config),
    email: normalizeEmail(input.email),
    paymentMethodId: validatePaymentMethodId(input.paymentMethodId),
    platform: validatePlatform(input.platform),
    appVersion: normalizeAppVersion(input.appVersion),
  };
};

/** Validates the body of `PATCH /monthly`. `coverFees` is required: leaving it out must not lower the amount. */
export const validateAmountUpdate = (body: unknown, config: DonationConfig): AmountRequest => {
  const input = asObject(body);
  if (typeof input.coverFees !== 'boolean') throw new DonationError('invalid_request');
  return validateAmounts(input, config);
};
