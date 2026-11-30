/**
 * Service configuration from environment variables (ConfigMap/Secret).
 *
 * `loadDonationConfig` is a pure function so it can be tested without a process environment. With
 * `DONATIONS_ENABLED=true` missing or invalid values abort the start (fail fast) and every problem
 * is reported by name. Without it the service runs in kill-switch mode: `/config` reports
 * `enabled: false`, payment endpoints answer 503.
 */

export type DonationInterval = 'one_time' | 'monthly';
/** Stripe minimum for EUR charges in cents. */
const STRIPE_MIN_CHARGE_CENTS = 50;

export interface DonationFeeConfig {
  /** Percentage of the standard EEA card fee, e.g. 1.5 */
  cardPct: number;
  cardFixedCents: number;
  sepaFixedCents: number;
  /** Stripe Billing surcharge on recurring payments in percent, e.g. 0.7 */
  billingPct: number;
}

export interface DonationConfig {
  enabled: boolean;
  /** Monthly donations are not offered by this service yet. */
  monthlyEnabled: false;
  stripe: {
    secretKey: string | null;
    publishableKey: string | null;
    webhookSecret: string | null;
    /** Stripe payment method configuration (pmc_…) that controls the offered payment methods. */
    paymentMethodConfigurationId: string | null;
  };
  merchantDisplayName: string;
  merchantCountryCode: 'DE';
  defaultInterval: DonationInterval;
  minAmountCents: number;
  maxAmountCents: number;
  presets: Record<DonationInterval, number[]>;
  fees: DonationFeeConfig;
  bankTransfer: { holder: string; iban: string; bic: string };
  legal: { privacyUrl: string; nonprofitProofUrl: string; simplifiedReceiptUrl: string };
  /** Recipient shown in the PaymentIntent description. */
  organization: string;
}

export class DonationConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Ungültige Spenden-Konfiguration: ${problems.join('; ')}`);
    this.name = 'DonationConfigError';
  }
}

type Env = Record<string, string | undefined>;

const nonEmpty = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const parseInteger = (env: Env, key: string, fallback: number, problems: string[]): number => {
  const raw = nonEmpty(env[key]);
  if (raw === null) return fallback;
  if (!/^\d+$/.test(raw)) {
    problems.push(`${key} muss eine ganze Zahl sein`);
    return fallback;
  }
  return Number(raw);
};

const parseNumber = (env: Env, key: string, fallback: number, problems: string[]): number => {
  const raw = nonEmpty(env[key]);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    problems.push(`${key} muss eine nicht-negative Zahl sein`);
    return fallback;
  }
  return value;
};

const parseIntegerList = (env: Env, key: string, fallback: number[], problems: string[]): number[] => {
  const raw = nonEmpty(env[key]);
  if (raw === null) return fallback;
  const parts = raw.split(',').map((part) => part.trim());
  if (parts.some((part) => !/^\d+$/.test(part))) {
    problems.push(`${key} muss eine kommagetrennte Liste ganzer Zahlen (Cent) sein`);
    return fallback;
  }
  return parts.map(Number);
};

export const keyMode = (key: string | null): 'test' | 'live' | null => {
  if (!key) return null;
  if (/^(sk|rk|pk)_test_/.test(key)) return 'test';
  if (/^(sk|rk|pk)_live_/.test(key)) return 'live';
  return null;
};

export const loadDonationConfig = (env: Env = process.env): DonationConfig => {
  const problems: string[] = [];

  const enabledRaw = nonEmpty(env.DONATIONS_ENABLED);
  if (enabledRaw !== null && enabledRaw !== 'true' && enabledRaw !== 'false') {
    problems.push('DONATIONS_ENABLED muss "true" oder "false" sein');
  }
  const enabled = enabledRaw === 'true';

  const defaultIntervalRaw = nonEmpty(env.DONATION_DEFAULT_INTERVAL) ?? 'one_time';
  if (defaultIntervalRaw === 'monthly') {
    problems.push('DONATION_DEFAULT_INTERVAL=monthly ist nicht möglich, solange Dauerspenden nicht angeboten werden');
  } else if (defaultIntervalRaw !== 'one_time') {
    problems.push('DONATION_DEFAULT_INTERVAL muss "one_time" sein');
  }

  const config: DonationConfig = {
    enabled,
    monthlyEnabled: false,
    stripe: {
      secretKey: nonEmpty(env.STRIPE_SECRET_KEY),
      publishableKey: nonEmpty(env.STRIPE_PUBLISHABLE_KEY),
      webhookSecret: nonEmpty(env.STRIPE_WEBHOOK_SECRET),
      paymentMethodConfigurationId: nonEmpty(env.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID),
    },
    merchantDisplayName: nonEmpty(env.DONATION_MERCHANT_DISPLAY_NAME) ?? 'DEMOCRACY Deutschland e.V.',
    merchantCountryCode: 'DE',
    defaultInterval: 'one_time',
    minAmountCents: parseInteger(env, 'DONATION_MIN_CENTS', 500, problems),
    maxAmountCents: parseInteger(env, 'DONATION_MAX_CENTS', 100000, problems),
    presets: {
      one_time: parseIntegerList(env, 'DONATION_PRESETS_ONE_TIME', [1000, 2500, 5000, 10000], problems),
      monthly: parseIntegerList(env, 'DONATION_PRESETS_MONTHLY', [500, 1000, 1500, 2500], problems),
    },
    fees: {
      cardPct: parseNumber(env, 'DONATION_FEE_CARD_PCT', 1.5, problems),
      cardFixedCents: parseInteger(env, 'DONATION_FEE_CARD_FIXED_CENTS', 25, problems),
      sepaFixedCents: parseInteger(env, 'DONATION_FEE_SEPA_FIXED_CENTS', 35, problems),
      billingPct: parseNumber(env, 'DONATION_FEE_BILLING_PCT', 0.7, problems),
    },
    bankTransfer: {
      holder: nonEmpty(env.DONATION_BANK_HOLDER) ?? 'DEMOCRACY Deutschland e.V.',
      iban: nonEmpty(env.DONATION_BANK_IBAN) ?? 'DE83 2605 0001 0056 1290 91',
      bic: nonEmpty(env.DONATION_BANK_BIC) ?? 'NOLADE21GOE',
    },
    legal: {
      privacyUrl: nonEmpty(env.DONATION_PRIVACY_URL) ?? 'https://democracy-deutschland.de/datenschutz/',
      nonprofitProofUrl:
        nonEmpty(env.DONATION_NONPROFIT_PROOF_URL) ??
        'https://www.democracy-deutschland.de/files/download/Gemeinnutzigkeit_DEMOCRACY.pdf',
      simplifiedReceiptUrl:
        nonEmpty(env.DONATION_SIMPLIFIED_RECEIPT_URL) ??
        'https://www.democracy-deutschland.de/files/download/Vereinfachter_Zuwendungsnachweis.pdf',
    },
    organization: nonEmpty(env.DONATION_RECEIPT_ORGANIZATION) ?? 'DEMOCRACY Deutschland e.V.',
  };

  // Amounts
  if (config.minAmountCents < STRIPE_MIN_CHARGE_CENTS) {
    problems.push(`DONATION_MIN_CENTS muss mindestens ${STRIPE_MIN_CHARGE_CENTS} sein (Stripe-Minimum)`);
  }
  if (config.maxAmountCents < config.minAmountCents) {
    problems.push('DONATION_MAX_CENTS muss größer oder gleich DONATION_MIN_CENTS sein');
  }
  for (const interval of ['one_time', 'monthly'] as const) {
    const outOfRange = config.presets[interval].filter(
      (cents) => cents < config.minAmountCents || cents > config.maxAmountCents,
    );
    if (outOfRange.length > 0) {
      problems.push(`Betragsvorschläge (${interval}) außerhalb von Mindest-/Höchstbetrag: ${outOfRange.join(', ')}`);
    }
  }
  if (config.fees.cardPct + config.fees.billingPct >= 100) {
    problems.push('Gebührensätze ergeben 100 % oder mehr');
  }

  // Stripe values are only required while donations are enabled.
  if (enabled) {
    const required: [string, string | null][] = [
      ['STRIPE_SECRET_KEY', config.stripe.secretKey],
      ['STRIPE_PUBLISHABLE_KEY', config.stripe.publishableKey],
      ['STRIPE_WEBHOOK_SECRET', config.stripe.webhookSecret],
      ['STRIPE_PAYMENT_METHOD_CONFIGURATION_ID', config.stripe.paymentMethodConfigurationId],
    ];
    for (const [key, value] of required) {
      if (!value) problems.push(`${key} fehlt, obwohl DONATIONS_ENABLED=true`);
    }
  }
  if (config.stripe.secretKey && !/^(sk|rk)_(test|live)_/.test(config.stripe.secretKey)) {
    problems.push('STRIPE_SECRET_KEY muss mit sk_ oder rk_ (test/live) beginnen');
  }
  if (config.stripe.publishableKey && !/^pk_(test|live)_/.test(config.stripe.publishableKey)) {
    problems.push('STRIPE_PUBLISHABLE_KEY muss mit pk_test_ oder pk_live_ beginnen');
  }
  const secretMode = keyMode(config.stripe.secretKey);
  const publishableMode = keyMode(config.stripe.publishableKey);
  if (secretMode && publishableMode && secretMode !== publishableMode) {
    problems.push('STRIPE_SECRET_KEY und STRIPE_PUBLISHABLE_KEY gehören zu unterschiedlichen Modi (test/live)');
  }
  if (config.stripe.webhookSecret && !config.stripe.webhookSecret.startsWith('whsec_')) {
    problems.push('STRIPE_WEBHOOK_SECRET muss mit whsec_ beginnen');
  }
  if (config.stripe.paymentMethodConfigurationId && !config.stripe.paymentMethodConfigurationId.startsWith('pmc_')) {
    problems.push('STRIPE_PAYMENT_METHOD_CONFIGURATION_ID muss mit pmc_ beginnen');
  }

  if (problems.length > 0) {
    throw new DonationConfigError(problems);
  }
  return config;
};
