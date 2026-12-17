/**
 * Service configuration from environment variables (ConfigMap/Secret).
 *
 * `loadDonationConfig` is a pure function so it can be tested without a process environment. Invalid
 * values always abort the start (fail fast), every problem reported by name. Missing values abort it
 * when they are needed: the values for managing and the webhook as soon as `STRIPE_SECRET_KEY` is set,
 * the values for new donations with `DONATIONS_ENABLED=true`. Without that flag the service runs in
 * kill-switch mode: `/config` reports `enabled: false`, payment endpoints answer 503.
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
  /** Offer new monthly donations. Existing ones can always be managed. */
  monthlyEnabled: boolean;
  stripe: {
    secretKey: string | null;
    publishableKey: string | null;
    webhookSecret: string | null;
    /** Stripe payment method configuration (pmc_…) that controls the offered payment methods. */
    paymentMethodConfigurationId: string | null;
    /** Product (prod_…) the prices of monthly donations belong to. */
    donationProductId: string | null;
    /** Customer portal configuration (bpc_…) for sessions opened from the app. */
    portalConfigurationId: string | null;
    /** Login link of the customer portal, for donors without their original device. */
    portalLoginUrl: string | null;
  };
  /**
   * Public base URL of this service (`https://<api host>`), for links Stripe sends donors back to.
   * Configured rather than taken from request headers, which a client could influence.
   */
  publicUrl: string | null;
  merchantDisplayName: string;
  merchantCountryCode: 'DE';
  defaultInterval: DonationInterval;
  minAmountCents: number;
  maxAmountCents: number;
  presets: Record<DonationInterval, number[]>;
  fees: DonationFeeConfig;
  bankTransfer: { holder: string; iban: string; bic: string };
  legal: { privacyUrl: string; nonprofitProofUrl: string; simplifiedReceiptUrl: string };
  /** Recipient shown in the payment description and on the receipt. */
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

const parseBoolean = (env: Env, key: string, fallback: boolean, problems: string[]): boolean => {
  const raw = nonEmpty(env[key]);
  if (raw !== null && raw !== 'true' && raw !== 'false') problems.push(`${key} muss "true" oder "false" sein`);
  return raw === null ? fallback : raw === 'true';
};

const parseInteger = (env: Env, key: string, fallback: number, problems: string[]): number => {
  const raw = nonEmpty(env[key]);
  if (raw === null) return fallback;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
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

  const enabled = parseBoolean(env, 'DONATIONS_ENABLED', false, problems);
  const monthlyEnabled = parseBoolean(env, 'DONATION_MONTHLY_ENABLED', true, problems);

  const defaultInterval = nonEmpty(env.DONATION_DEFAULT_INTERVAL) ?? (monthlyEnabled ? 'monthly' : 'one_time');
  if (defaultInterval !== 'one_time' && defaultInterval !== 'monthly') {
    problems.push('DONATION_DEFAULT_INTERVAL muss "one_time" oder "monthly" sein');
  } else if (defaultInterval === 'monthly' && !monthlyEnabled) {
    problems.push('DONATION_DEFAULT_INTERVAL=monthly ist nicht möglich, wenn DONATION_MONTHLY_ENABLED=false');
  }

  const config: DonationConfig = {
    enabled,
    monthlyEnabled,
    stripe: {
      secretKey: nonEmpty(env.STRIPE_SECRET_KEY),
      publishableKey: nonEmpty(env.STRIPE_PUBLISHABLE_KEY),
      webhookSecret: nonEmpty(env.STRIPE_WEBHOOK_SECRET),
      paymentMethodConfigurationId: nonEmpty(env.STRIPE_PAYMENT_METHOD_CONFIGURATION_ID),
      donationProductId: nonEmpty(env.STRIPE_DONATION_PRODUCT_ID),
      portalConfigurationId: nonEmpty(env.STRIPE_PORTAL_CONFIGURATION_ID),
      portalLoginUrl: nonEmpty(env.STRIPE_PORTAL_LOGIN_URL),
    },
    publicUrl: nonEmpty(env.DONATIONS_PUBLIC_URL)?.replace(/\/+$/, '') ?? null,
    merchantDisplayName: nonEmpty(env.DONATION_MERCHANT_DISPLAY_NAME) ?? 'DEMOCRACY Deutschland e.V.',
    merchantCountryCode: 'DE',
    defaultInterval: defaultInterval === 'monthly' ? 'monthly' : 'one_time',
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
  // Gerechnet wird in Basispunkten: 99,996 % sind dort schon 100 %.
  if (Math.round(config.fees.cardPct * 100) + Math.round(config.fees.billingPct * 100) >= 10_000) {
    problems.push('Gebührensätze ergeben 100 % oder mehr');
  }

  // With a secret key, monthly donations may exist (also while the kill switch is on): managing,
  // cancelling, receipts and the portal must keep working, independent of the two flags.
  if (config.stripe.secretKey) {
    const requiredForManaging: [string, string | null][] = [
      ['STRIPE_WEBHOOK_SECRET', config.stripe.webhookSecret],
      // Without an own configuration Stripe uses the account default, which is shared with DonorBox.
      ['STRIPE_PORTAL_CONFIGURATION_ID', config.stripe.portalConfigurationId],
      ['DONATIONS_PUBLIC_URL', config.publicUrl],
    ];
    for (const [key, value] of requiredForManaging) {
      if (!value) problems.push(`${key} fehlt, obwohl STRIPE_SECRET_KEY gesetzt ist`);
    }
  }
  if (config.publicUrl && !/^(https:\/\/[^/\s]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/.test(config.publicUrl)) {
    problems.push('DONATIONS_PUBLIC_URL muss https://<host> sein (http nur für localhost)');
  }

  // Stripe values for new donations are only required while donations are enabled.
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
    if (monthlyEnabled) {
      const requiredMonthly: [string, string | null][] = [
        ['STRIPE_DONATION_PRODUCT_ID', config.stripe.donationProductId],
      ];
      for (const [key, value] of requiredMonthly) {
        if (!value) problems.push(`${key} fehlt für Dauerspenden (oder DONATION_MONTHLY_ENABLED=false setzen)`);
      }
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
  if (config.stripe.donationProductId && !config.stripe.donationProductId.startsWith('prod_')) {
    problems.push('STRIPE_DONATION_PRODUCT_ID muss mit prod_ beginnen');
  }
  if (config.stripe.portalConfigurationId && !config.stripe.portalConfigurationId.startsWith('bpc_')) {
    problems.push('STRIPE_PORTAL_CONFIGURATION_ID muss mit bpc_ beginnen');
  }
  // The app rejects the whole configuration if this is not a URL, so check it here.
  if (config.stripe.portalLoginUrl && !/^https:\/\/\S+$/.test(config.stripe.portalLoginUrl)) {
    problems.push('STRIPE_PORTAL_LOGIN_URL muss mit https:// beginnen');
  }

  if (problems.length > 0) {
    throw new DonationConfigError(problems);
  }
  return config;
};
