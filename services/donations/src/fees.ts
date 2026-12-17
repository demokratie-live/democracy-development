import type { DonationFeeConfig, DonationInterval } from './config';

/**
 * Optional fee coverage.
 *
 * The charged amount T is grossed up so that at least the chosen amount A reaches the association
 * after fees, based on the more expensive of standard EEA card and SEPA, plus Stripe Billing for
 * monthly donations:
 *
 *   T = max( (A + fixCard) / (1 − pctCard − b), (A + fixSepa) / (1 − b) ),  b = billingPct (monthly only)
 *
 * Calculated in cents and basis points (1 % = 100 bp) with integers, rounded up to whole cents, so
 * no floating point artefacts (e.g. 1040.9999…) occur. The app uses the same formula for display
 * only; the result of this module is binding.
 */

const BASIS_POINTS = 10_000;

const toBasisPoints = (percent: number): number => Math.round(percent * 100);

/** Integer division rounding up, for positive values. */
const ceilDiv = (numerator: number, denominator: number): number =>
  Math.floor((numerator + denominator - 1) / denominator);

const grossUp = (amountCents: number, fixedCents: number, percentBp: number): number => {
  const denominator = BASIS_POINTS - percentBp;
  if (denominator <= 0) {
    throw new RangeError('Gebührensätze ergeben 100 % oder mehr');
  }
  return ceilDiv((amountCents + fixedCents) * BASIS_POINTS, denominator);
};

export const chargedAmountCents = (
  baseAmountCents: number,
  options: { coverFees: boolean; interval: DonationInterval },
  fees: DonationFeeConfig,
): number => {
  if (!Number.isInteger(baseAmountCents) || baseAmountCents <= 0) {
    throw new RangeError('Betrag muss eine positive ganze Zahl in Cent sein');
  }
  if (!options.coverFees) {
    return baseAmountCents;
  }
  const billingBp = options.interval === 'monthly' ? toBasisPoints(fees.billingPct) : 0;
  const viaCard = grossUp(baseAmountCents, fees.cardFixedCents, toBasisPoints(fees.cardPct) + billingBp);
  const viaSepa = grossUp(baseAmountCents, fees.sepaFixedCents, billingBp);
  return Math.max(viaCard, viaSepa);
};
