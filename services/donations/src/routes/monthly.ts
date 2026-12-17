import type { FastifyReply, FastifyRequest } from 'fastify';
import type Stripe from 'stripe';
import type { DonationConfig } from '../config';
import { DONATION_SOURCE } from '../constants';
import { findOwnSubscription, readDonorCredentials, sameHash } from '../donorKey';
import { DonationError } from '../errors';
import { chargedAmountCents } from '../fees';
import { cancelNow, idOf, isoDate, isScheduledToEnd, paymentInFlight } from '../handlers/shared';
import { donationLog } from '../log';
import { stripeErrorCode, toDonationError } from '../stripeHelpers';
import { validateDonationRequest, validateIdempotencyKey } from '../validation';

/**
 * `POST /donations/v1/monthly` (deferred intent): creates a Stripe Billing subscription with an
 * inline price and returns the client secret of the first invoice; the app confirms it in the payment
 * sheet (`setupFutureUsage: OffSession`).
 *
 * `paymentMethodId` is validated but not passed on: the payment sheet confirms the first invoice with
 * the chosen method itself, `save_default_payment_method` then makes it the default.
 *
 * The app sends the subscription ID it already knows, if any. A running subscription blocks a second
 * one, an unpaid one (e.g. declined card) is replaced. Without a database there is no lock across
 * devices: a donor can set up one monthly donation per device, as before.
 *
 * Customers are never looked up by e-mail. The address is unconfirmed, and the donor key opens the
 * customer portal of its customer.
 */

/** Statuses in which Stripe may still charge the donor. */
const RUNNING = new Set<Stripe.Subscription.Status>(['active', 'trialing', 'past_due', 'unpaid', 'paused']);

/**
 * Other running subscriptions of the same customer with the same donor key. The app sends only the
 * subscription it saved last; one it lost (e.g. after restoring an older backup) would otherwise be
 * charged in addition. Without `status` Stripe lists only subscriptions that are not cancelled.
 */
const runningSiblings = async (
  stripe: Stripe,
  current: Stripe.Subscription,
  keyHash: string,
): Promise<Stripe.Subscription[]> => {
  let siblings: Stripe.ApiList<Stripe.Subscription>;
  try {
    siblings = await stripe.subscriptions.list({ customer: idOf(current.customer) as string, limit: 100 });
  } catch (error) {
    // Customer deleted at Stripe: it has no subscriptions left, customerFor creates a new one.
    if ((error as { code?: string })?.code === 'resource_missing') return [];
    throw error;
  }
  return siblings.data.filter(
    (other) =>
      other.id !== current.id &&
      other.metadata?.source === DONATION_SOURCE &&
      sameHash(other.metadata?.key_hash, keyHash) &&
      RUNNING.has(other.status),
  );
};

export const monthlyRoute =
  ({ config, stripe }: { config: DonationConfig; stripe: Stripe }) =>
  async (request: FastifyRequest, reply: FastifyReply) => {
    const credentials = readDonorCredentials(request.headers);
    const idempotencyKey = validateIdempotencyKey(request.headers['idempotency-key']);
    const input = validateDonationRequest(request.body, config);
    const { email } = input;
    if (!email) throw new DonationError('email_required');
    const amount = chargedAmountCents(
      input.amountCents,
      { coverFees: input.coverFees, interval: 'monthly' },
      config.fees,
    );
    // The app displayed another amount (outdated fees): create nothing at Stripe.
    if (input.expectedChargedAmountCents !== null && input.expectedChargedAmountCents !== amount) {
      throw new DonationError('amount_changed');
    }
    const product = config.stripe.donationProductId;
    if (!product) throw new DonationError('donations_disabled');

    /** Keeps the customer of the known subscription, unless it was deleted at Stripe. */
    const customerFor = async (current: Stripe.Subscription | null): Promise<string> => {
      const known = idOf(current?.customer);
      if (known) {
        try {
          const updated = await stripe.customers.update(
            known,
            { email },
            { idempotencyKey: `${idempotencyKey}:customer-email` },
          );
          return updated.id;
        } catch (error) {
          if ((error as { code?: string })?.code !== 'resource_missing') throw error;
        }
      }
      const created = await stripe.customers.create(
        { email, preferred_locales: ['de'], metadata: { source: DONATION_SOURCE, kind: 'monthly' } },
        { idempotencyKey: `${idempotencyKey}:customer` },
      );
      return created.id;
    };

    let subscription: Stripe.Subscription;
    try {
      const current = await findOwnSubscription(stripe, credentials);
      const running = current !== null && RUNNING.has(current.status);
      if (running && !isScheduledToEnd(current)) throw new DonationError('subscription_exists');
      if (current && (await paymentInFlight(stripe, current))) throw new DonationError('payment_in_progress');
      const siblings = current ? await runningSiblings(stripe, current, credentials.keyHash) : [];
      if (siblings.some((other) => !isScheduledToEnd(other))) throw new DonationError('subscription_exists');

      subscription = await stripe.subscriptions.create(
        {
          customer: await customerFor(current),
          items: [{ price_data: { currency: 'eur', product, unit_amount: amount, recurring: { interval: 'month' } } }],
          payment_behavior: 'default_incomplete',
          payment_settings: { save_default_payment_method: 'on_subscription' },
          description: `Monatliche Spende an ${config.organization}`,
          metadata: {
            source: DONATION_SOURCE,
            interval: 'monthly',
            key_hash: credentials.keyHash,
            base_amount: String(input.amountCents),
            cover_fees: String(input.coverFees),
            platform: input.platform,
            app_version: input.appVersion ?? '',
          },
          expand: ['latest_invoice.confirmation_secret'],
        },
        { idempotencyKey: `${idempotencyKey}:subscription` },
      );
      const created = subscription;

      // Only after the new one exists, so a failed create keeps the old state. A replayed create (same
      // Idempotency-Key, the app already sends the new subscription) returns `current` itself.
      if (current && current.id !== created.id) {
        if (current.status === 'incomplete') {
          // The payment sheet may have confirmed the old attempt since the check above.
          if (await paymentInFlight(stripe, current)) {
            await cancelNow(stripe, created.id).catch((error: unknown) =>
              donationLog.warn('Neue Dauerspende konnte nicht beendet werden', {
                stripeId: created.id,
                code: stripeErrorCode(error),
              }),
            );
            throw new DonationError('payment_in_progress');
          }
          // An unpaid attempt is replaced; it would expire on its own after 23 hours anyway.
          await cancelNow(stripe, current.id).then(
            () => donationLog.info('Unbezahlte Dauerspende ersetzt', { stripeId: current.id }),
            (error: unknown) =>
              donationLog.warn('Unbezahlte Dauerspende konnte nicht beendet werden', {
                stripeId: current.id,
                code: stripeErrorCode(error),
              }),
          );
        }
        // A cancelled donation that still runs until the end of its period could be reactivated in the
        // customer portal and would then be charged in addition, so it must end now. If that fails, the
        // new one is not paid (error to the app); it stays unpaid and expires.
        if (running) await cancelNow(stripe, current.id);
      }
      // The same for cancelled siblings with this key that still run.
      for (const other of siblings) if (other.id !== created.id) await cancelNow(stripe, other.id);
    } catch (error) {
      if (error instanceof DonationError) throw error;
      donationLog.warn('Dauerspende konnte nicht angelegt werden', { code: stripeErrorCode(error) });
      throw toDonationError(error);
    }

    const invoice = subscription.latest_invoice as Stripe.Invoice | null;
    const clientSecret = invoice?.confirmation_secret?.client_secret;
    if (!clientSecret) {
      donationLog.error('Dauerspende ohne confirmation_secret', { stripeId: subscription.id });
      throw new DonationError('stripe_error');
    }
    donationLog.info('Dauerspende angelegt', { stripeId: subscription.id });
    return reply.send({
      clientSecret,
      subscriptionId: subscription.id,
      chargedAmountCents: amount,
      currentPeriodEnd: isoDate(subscription.items.data[0]?.current_period_end),
    });
  };
