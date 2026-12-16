import type { FastifyReply, FastifyRequest } from 'fastify';
import type Stripe from 'stripe';
import type { DonationConfig } from '../config';
import { findOwnSubscription, readDonorCredentials } from '../donorKey';
import { DonationError } from '../errors';
import { chargedAmountCents } from '../fees';
import { firstPaymentInFlight, idOf, isoDate, isScheduledToEnd } from '../handlers/shared';
import { donationLog } from '../log';
import { stripeErrorCode, toDonationError } from '../stripeHelpers';
import { validateAmountUpdate, validateIdempotencyKey } from '../validation';

/**
 * Managing a monthly donation: `GET/PATCH/DELETE /monthly` and `POST /monthly/portal-session`. Only
 * with the donor key. Deliberately not behind the kill switch: donors must always be able to cancel.
 */

/**
 * Return from the customer portal into the app. The portal's back link does nothing for app schemes
 * like `democracy://` (checked 2026-12-16 on iOS), so it points to `GET /monthly/portal-return`,
 * which redirects to the app. The in-app browser intercepts that redirect and closes.
 */
export const PORTAL_RETURN_PATH = '/monthly/portal-return';
const APP_RETURN_URL = 'democracy://donate/manage';

/** `GET /monthly/portal-return`: no credentials, nothing to look up, only the redirect. */
export const portalReturnRoute = async (_request: FastifyRequest, reply: FastifyReply) =>
  reply.header('Cache-Control', 'no-store').redirect(APP_RETURN_URL, 302);

type PublicStatus = 'incomplete' | 'active' | 'past_due' | 'canceled' | 'incomplete_expired';
const STATUS: Partial<Record<Stripe.Subscription.Status, PublicStatus>> = {
  incomplete: 'incomplete',
  incomplete_expired: 'incomplete_expired',
  active: 'active',
  trialing: 'active',
  past_due: 'past_due',
  unpaid: 'past_due',
  paused: 'past_due',
  canceled: 'canceled',
};
const PAYMENT_TROUBLE = new Set<Stripe.Subscription.Status>(['incomplete', 'past_due', 'unpaid']);
const CANCEL_IMMEDIATELY = new Set<Stripe.Subscription.Status>(['incomplete', 'past_due', 'unpaid', 'paused']);
const EXPAND = ['default_payment_method', 'latest_invoice'];

/** German text for a declined payment. Stripe's English messages are never passed on. */
const paymentErrorMessage = (error: Stripe.PaymentIntent.LastPaymentError): string => {
  switch (error.decline_code ?? error.code) {
    case 'expired_card':
      return 'Die Karte ist abgelaufen.';
    case 'insufficient_funds':
      return 'Das Konto war nicht ausreichend gedeckt.';
    case 'card_declined':
    case 'generic_decline':
    case 'do_not_honor':
      return 'Die Karte wurde abgelehnt.';
    default:
      return error.payment_method?.type === 'sepa_debit'
        ? 'Die Lastschrift ist fehlgeschlagen.'
        : 'Die Abbuchung ist fehlgeschlagen.';
  }
};

const paymentMethodLabel = (method: Stripe.PaymentMethod): string => {
  switch (method.type) {
    case 'card': {
      const wallet = method.card?.wallet?.type;
      if (wallet === 'apple_pay') return 'Apple Pay';
      if (wallet === 'google_pay') return 'Google Pay';
      return method.card?.last4 ? `Karte (•••• ${method.card.last4})` : 'Karte';
    }
    case 'sepa_debit':
      return method.sepa_debit?.last4 ? `SEPA-Lastschrift (•••• ${method.sepa_debit.last4})` : 'SEPA-Lastschrift';
    case 'paypal':
      return 'PayPal';
    default:
      return method.type;
  }
};

interface ManageDeps {
  config: DonationConfig;
  stripe: Stripe;
  /** Public path of `portalReturnRoute`, including the prefix. */
  portalReturnPath: string;
}

export const createManageRoutes = ({ config, stripe, portalReturnPath }: ManageDeps) => {
  const lastPaymentError = async (subscription: Stripe.Subscription) => {
    const invoice = subscription.latest_invoice as Stripe.Invoice | null;
    if (!PAYMENT_TROUBLE.has(subscription.status) || !invoice?.id || invoice.status !== 'open') return null;
    const payments = await stripe.invoicePayments.list({
      invoice: invoice.id,
      limit: 1,
      expand: ['data.payment.payment_intent'],
    });
    const intent = payments.data[0]?.payment?.payment_intent;
    const error = typeof intent === 'object' ? intent?.last_payment_error : null;
    return error ? { message: paymentErrorMessage(error), at: isoDate(invoice.created) } : null;
  };

  const toStatus = async (subscription: Stripe.Subscription) => {
    const item = subscription.items.data[0];
    const amountCents = item?.price?.unit_amount ?? 0;
    const invoice = subscription.latest_invoice as Stripe.Invoice | null;
    const method = subscription.default_payment_method as Stripe.PaymentMethod | null;
    return {
      // Unknown future statuses: show as payment trouble rather than dropping the field.
      status: STATUS[subscription.status] ?? 'past_due',
      cancelAtPeriodEnd: isScheduledToEnd(subscription),
      amountCents,
      baseAmountCents: Number(subscription.metadata?.base_amount) || amountCents,
      coverFees: subscription.metadata?.cover_fees === 'true',
      currentPeriodEnd: isoDate(subscription.cancel_at ?? item?.current_period_end),
      paymentMethod: method ? { type: method.type, label: paymentMethodLabel(method) } : null,
      // SEPA: the subscription is active at once, the first invoice stays open until the debit went through.
      firstPaymentPending:
        subscription.status === 'active' &&
        invoice?.billing_reason === 'subscription_create' &&
        invoice.status === 'open',
      lastPaymentError: await lastPaymentError(subscription),
    };
  };

  /** Resolves the subscription from the credentials and maps errors to the API format. */
  const handle =
    (name: string, action: (subscription: Stripe.Subscription, request: FastifyRequest) => Promise<unknown>) =>
    async (request: FastifyRequest, reply: FastifyReply) => {
      try {
        const subscription = await findOwnSubscription(stripe, readDonorCredentials(request.headers), EXPAND);
        if (!subscription) throw new DonationError('not_found');
        return reply.header('Cache-Control', 'no-store').send(await action(subscription, request));
      } catch (error) {
        if (!(error instanceof DonationError)) {
          donationLog.warn(`Dauerspende verwalten fehlgeschlagen (${name})`, { code: stripeErrorCode(error) });
        }
        throw toDonationError(error);
      }
    };

  return {
    get: handle('get', toStatus),

    update: handle('update', async (subscription, request) => {
      const idempotencyKey = validateIdempotencyKey(request.headers['idempotency-key']);
      const input = validateAmountUpdate(request.body, config);
      const amount = chargedAmountCents(
        input.amountCents,
        { coverFees: input.coverFees, interval: 'monthly' },
        config.fees,
      );
      if (input.expectedChargedAmountCents !== null && input.expectedChargedAmountCents !== amount) {
        throw new DonationError('amount_changed');
      }
      const item = subscription.items.data[0];
      const product = idOf(item?.price.product as string | { id: string } | undefined);
      if (subscription.status !== 'active' || isScheduledToEnd(subscription) || !item || !product) {
        throw new DonationError('not_active');
      }
      if (item.price.unit_amount === amount && subscription.metadata?.base_amount === String(input.amountCents)) {
        return toStatus(subscription);
      }
      const updated = await stripe.subscriptions.update(
        subscription.id,
        {
          items: [
            {
              id: item.id,
              price_data: { currency: 'eur', product, unit_amount: amount, recurring: { interval: 'month' } },
            },
          ],
          // The new amount applies from the next charge on, nothing is settled pro rata.
          proration_behavior: 'none',
          metadata: { base_amount: String(input.amountCents), cover_fees: String(input.coverFees) },
          expand: EXPAND,
        },
        { idempotencyKey: `${idempotencyKey}:update` },
      );
      donationLog.info('Betrag der Dauerspende geändert', { stripeId: subscription.id });
      return toStatus(updated);
    }),

    cancel: handle('cancel', async (subscription) => {
      const ongoing = subscription.status === 'active' || subscription.status === 'trialing';
      if (ongoing && !isScheduledToEnd(subscription)) {
        // At the end of the paid month; a first direct debit in progress is still collected.
        const updated = await stripe.subscriptions.update(subscription.id, {
          cancel_at_period_end: true,
          expand: EXPAND,
        });
        donationLog.info('Dauerspende zum Periodenende gekündigt', { stripeId: subscription.id });
        return toStatus(updated);
      }
      if (await firstPaymentInFlight(stripe, subscription)) throw new DonationError('payment_in_progress');
      if (CANCEL_IMMEDIATELY.has(subscription.status)) {
        const canceled = await stripe.subscriptions.cancel(subscription.id, { expand: EXPAND });
        donationLog.info('Dauerspende sofort beendet', { stripeId: subscription.id });
        return toStatus(canceled);
      }
      // Already cancelled or ended: idempotent, return the current state.
      return toStatus(subscription);
    }),

    portalSession: handle('portal', async (subscription) => {
      const session = await stripe.billingPortal.sessions.create({
        customer: idOf(subscription.customer) as string,
        configuration: config.stripe.portalConfigurationId ?? undefined,
        // Configured, not from request headers: Stripe shows this link on its own page.
        return_url: `${config.publicUrl}${portalReturnPath}`,
        locale: 'de',
      });
      return { url: session.url };
    }),
  };
};
