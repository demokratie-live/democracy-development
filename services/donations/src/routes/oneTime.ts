import type { FastifyReply, FastifyRequest } from 'fastify';
import type Stripe from 'stripe';
import type { DonationConfig } from '../config';
import { DONATION_SOURCE } from '../constants';
import { DonationError } from '../errors';
import { chargedAmountCents } from '../fees';
import { donationLog } from '../log';
import { findOrCreateDonor, stripeErrorCode, toDonationError } from '../stripeHelpers';
import { validateDonationRequest, validateIdempotencyKey } from '../validation';

/**
 * `POST /donations/v1/one-time` (deferred intent): the app already created a PaymentMethod in the
 * payment sheet; the server creates the PaymentIntent with the binding amount, the app then confirms
 * it with the client secret. With an e-mail address Stripe sends the receipt (`receipt_email`).
 */
export const oneTimeRoute =
  ({ config, stripe }: { config: DonationConfig; stripe: Stripe }) =>
  async (request: FastifyRequest, reply: FastifyReply) => {
    const idempotencyKey = validateIdempotencyKey(request.headers['idempotency-key']);
    const input = validateDonationRequest(request.body, config);
    const amount = chargedAmountCents(
      input.amountCents,
      { coverFees: input.coverFees, interval: 'one_time' },
      config.fees,
    );
    // The app displayed another amount (outdated fees): create nothing at Stripe.
    if (input.expectedChargedAmountCents !== null && input.expectedChargedAmountCents !== amount) {
      throw new DonationError('amount_changed');
    }

    let intent: Stripe.PaymentIntent;
    try {
      const customer = input.email ? await findOrCreateDonor(stripe, input.email, idempotencyKey) : undefined;
      intent = await stripe.paymentIntents.create(
        {
          amount,
          currency: 'eur',
          customer,
          receipt_email: input.email ?? undefined,
          payment_method: input.paymentMethodId,
          payment_method_configuration: config.stripe.paymentMethodConfigurationId ?? undefined,
          automatic_payment_methods: { enabled: true },
          // Must match the app's `captureMethod` (the payment sheet checks it before confirming).
          // Deliberately "automatic": stripe-react-native 0.38.6 (iOS) cannot read "automatic_async",
          // the API default since 2024, and aborts otherwise.
          capture_method: 'automatic',
          description: `Spende an ${config.organization}`,
          statement_descriptor_suffix: 'SPENDE',
          metadata: {
            source: DONATION_SOURCE,
            interval: 'one_time',
            base_amount: String(input.amountCents),
            cover_fees: String(input.coverFees),
            platform: input.platform,
            app_version: input.appVersion ?? '',
          },
        },
        { idempotencyKey: `${idempotencyKey}:payment_intent` },
      );
    } catch (error) {
      const failure = toDonationError(error);
      donationLog.warn('Einzelspende konnte nicht angelegt werden', { code: stripeErrorCode(error) });
      throw failure;
    }

    if (!intent.client_secret) {
      donationLog.error('PaymentIntent ohne client_secret', { stripeId: intent.id });
      throw new DonationError('stripe_error');
    }
    donationLog.info('Einzelspende angelegt', { stripeId: intent.id });
    return reply.send({ clientSecret: intent.client_secret, paymentIntentId: intent.id, chargedAmountCents: amount });
  };
