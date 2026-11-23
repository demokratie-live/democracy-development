/**
 * Error format of the donations API: `{ error: { code, message } }`.
 * `message` is German, may be shown in the app and never contains personal data.
 */

export type DonationErrorCode =
  | 'invalid_request'
  | 'amount_out_of_range'
  | 'amount_changed'
  | 'invalid_email'
  | 'invalid_platform'
  | 'invalid_payment_method'
  | 'payment_method_not_allowed'
  | 'invalid_idempotency_key'
  | 'idempotency_conflict'
  | 'rate_limited'
  | 'donations_disabled'
  | 'invalid_signature'
  | 'stripe_error'
  | 'internal_error';

const MESSAGES: Record<DonationErrorCode, string> = {
  invalid_request: 'Die Anfrage ist ungültig.',
  amount_out_of_range: 'Der Betrag liegt außerhalb des erlaubten Bereichs.',
  amount_changed: 'Der Betrag hat sich geändert (neue Gebührensätze). Bitte prüfe den Betrag und spende erneut.',
  invalid_email: 'Bitte gib eine gültige E-Mail-Adresse an.',
  invalid_platform: 'Unbekannte Plattform.',
  invalid_payment_method: 'Die Zahlungsart ist ungültig.',
  payment_method_not_allowed: 'Diese Zahlungsart ist hierfür leider nicht verfügbar.',
  invalid_idempotency_key: 'Die Anfrage ist ungültig (Idempotency-Key).',
  idempotency_conflict: 'Dieser Zahlungsversuch wurde bereits verarbeitet. Bitte versuche es erneut.',
  rate_limited: 'Zu viele Versuche. Bitte warte ein paar Minuten.',
  donations_disabled: 'Spenden in der App sind gerade nicht möglich. Du kannst gerne per Überweisung spenden.',
  invalid_signature: 'Ungültige Signatur.',
  stripe_error: 'Der Zahlungsdienst ist gerade nicht erreichbar. Bitte versuche es später erneut.',
  internal_error: 'Es ist ein Fehler aufgetreten. Bitte versuche es später erneut.',
};

const STATUS: Partial<Record<DonationErrorCode, number>> = {
  amount_changed: 409,
  idempotency_conflict: 409,
  rate_limited: 429,
  donations_disabled: 503,
  stripe_error: 502,
  internal_error: 500,
};

export class DonationError extends Error {
  readonly status: number;

  constructor(public readonly code: DonationErrorCode) {
    super(MESSAGES[code]);
    this.name = 'DonationError';
    this.status = STATUS[code] ?? 400;
  }

  toBody() {
    return { error: { code: this.code, message: this.message } };
  }
}
