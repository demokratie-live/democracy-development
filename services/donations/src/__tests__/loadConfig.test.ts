import { describe, it, expect } from 'vitest';
import { DonationConfigError, loadDonationConfig } from '../config';

const stripeTestEnv = {
  DONATIONS_ENABLED: 'true',
  STRIPE_SECRET_KEY: 'rk_test_abc',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_abc',
  STRIPE_WEBHOOK_SECRET: 'whsec_abc',
  STRIPE_PAYMENT_METHOD_CONFIGURATION_ID: 'pmc_abc',
  STRIPE_DONATION_PRODUCT_ID: 'prod_abc',
  STRIPE_PORTAL_CONFIGURATION_ID: 'bpc_abc',
  DONATIONS_PUBLIC_URL: 'https://api.example.org',
};

const problemsOf = (env: Record<string, string>) => {
  try {
    loadDonationConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(DonationConfigError);
    return (error as DonationConfigError).problems;
  }
  return [];
};

describe('loadDonationConfig', () => {
  it('ist ohne Umgebungsvariablen deaktiviert und nutzt die Standardwerte', () => {
    const config = loadDonationConfig({});
    expect(config.enabled).toBe(false);
    expect(config.monthlyEnabled).toBe(true);
    expect(config.minAmountCents).toBe(500);
    expect(config.maxAmountCents).toBe(100000);
    expect(config.defaultInterval).toBe('monthly');
    expect(config.presets.monthly).toEqual([500, 1000, 1500, 2500]);
    expect(config.stripe.paymentMethodConfigurationId).toBeNull();
    expect(config.fees).toEqual({ cardPct: 1.5, cardFixedCents: 25, sepaFixedCents: 35, billingPct: 0.7 });
    expect(config.bankTransfer.iban).toBe('DE83 2605 0001 0056 1290 91');
  });

  it('lädt eine vollständige Testmodus-Konfiguration ohne SMTP und Mongo', () => {
    const config = loadDonationConfig({
      ...stripeTestEnv,
      DONATION_PRESETS_ONE_TIME: '500, 2000',
    });
    expect(config.enabled).toBe(true);
    expect(config.stripe.paymentMethodConfigurationId).toBe('pmc_abc');
    expect(config.presets.one_time).toEqual([500, 2000]);
  });

  it('verlangt bei aktiviertem Dienst alle Stripe-Werte und nennt jeden fehlenden', () => {
    expect(problemsOf({ DONATIONS_ENABLED: 'true' })).toEqual([
      'STRIPE_SECRET_KEY fehlt, obwohl DONATIONS_ENABLED=true',
      'STRIPE_PUBLISHABLE_KEY fehlt, obwohl DONATIONS_ENABLED=true',
      'STRIPE_WEBHOOK_SECRET fehlt, obwohl DONATIONS_ENABLED=true',
      'STRIPE_PAYMENT_METHOD_CONFIGURATION_ID fehlt, obwohl DONATIONS_ENABLED=true',
      'STRIPE_DONATION_PRODUCT_ID fehlt für Dauerspenden (oder DONATION_MONTHLY_ENABLED=false setzen)',
    ]);
  });

  it('verlangt mit Secret Key auch bei abgeschaltetem Dienst alles fürs Verwalten und Kündigen', () => {
    expect(problemsOf({ DONATIONS_ENABLED: 'false', STRIPE_SECRET_KEY: 'rk_test_abc' })).toEqual([
      'STRIPE_WEBHOOK_SECRET fehlt, obwohl STRIPE_SECRET_KEY gesetzt ist',
      'STRIPE_PORTAL_CONFIGURATION_ID fehlt, obwohl STRIPE_SECRET_KEY gesetzt ist',
      'DONATIONS_PUBLIC_URL fehlt, obwohl STRIPE_SECRET_KEY gesetzt ist',
    ]);
  });

  it('nimmt die öffentliche Adresse ohne Schrägstrich am Ende, http nur für localhost', () => {
    expect(loadDonationConfig({ ...stripeTestEnv, DONATIONS_PUBLIC_URL: 'https://api.example.org/' }).publicUrl).toBe(
      'https://api.example.org',
    );
    expect(loadDonationConfig({ ...stripeTestEnv, DONATIONS_PUBLIC_URL: 'http://localhost:3010' }).publicUrl).toBe(
      'http://localhost:3010',
    );
    for (const url of ['http://api.example.org', 'https://api.example.org/pfad', 'api.example.org']) {
      expect(problemsOf({ ...stripeTestEnv, DONATIONS_PUBLIC_URL: url }).join(' ')).toContain('DONATIONS_PUBLIC_URL');
    }
  });

  it('braucht ohne Dauerspenden kein Produkt', () => {
    const config = loadDonationConfig({
      ...stripeTestEnv,
      STRIPE_DONATION_PRODUCT_ID: '',
      DONATION_MONTHLY_ENABLED: 'false',
    });
    expect(config).toMatchObject({ enabled: true, monthlyEnabled: false, defaultInterval: 'one_time' });
  });

  it('erkennt gemischte Test-/Live-Schlüssel', () => {
    expect(problemsOf({ ...stripeTestEnv, STRIPE_PUBLISHABLE_KEY: 'pk_live_abc' })).toEqual([
      expect.stringContaining('unterschiedlichen Modi'),
    ]);
  });

  it('lehnt einen Publishable Key als Secret Key ab', () => {
    expect(problemsOf({ ...stripeTestEnv, STRIPE_SECRET_KEY: 'pk_test_abc' })).toEqual([
      expect.stringContaining('STRIPE_SECRET_KEY muss mit sk_ oder rk_'),
    ]);
  });

  it('lehnt „monatlich“ als Vorauswahl ab, wenn Dauerspenden abgeschaltet sind', () => {
    expect(problemsOf({ DONATION_DEFAULT_INTERVAL: 'monthly', DONATION_MONTHLY_ENABLED: 'false' })).toEqual([
      expect.stringContaining('DONATION_MONTHLY_ENABLED=false'),
    ]);
  });

  it.each([
    [{ DONATION_MIN_CENTS: '10' }, 'Stripe-Minimum'],
    [{ DONATION_MIN_CENTS: '2000', DONATION_MAX_CENTS: '1000' }, 'DONATION_MAX_CENTS'],
    [{ DONATION_PRESETS_MONTHLY: '100,500' }, 'außerhalb'],
    [{ STRIPE_PAYMENT_METHOD_CONFIGURATION_ID: 'card,sepa_debit' }, 'pmc_'],
    [{ DONATION_DEFAULT_INTERVAL: 'weekly' }, 'DONATION_DEFAULT_INTERVAL'],
    [{ DONATION_MIN_CENTS: '5,00' }, 'ganze Zahl'],
    [{ DONATION_FEE_CARD_PCT: '1,5' }, 'DONATION_FEE_CARD_PCT'],
    [{ DONATION_FEE_CARD_PCT: '99.996', DONATION_FEE_BILLING_PCT: '0' }, '100 %'],
    [{ DONATION_MAX_CENTS: '99999999999999999999' }, 'ganze Zahl'],
    [{ DONATIONS_ENABLED: 'yes' }, 'DONATIONS_ENABLED'],
    [{ DONATION_MONTHLY_ENABLED: 'nein' }, 'DONATION_MONTHLY_ENABLED'],
    [{ STRIPE_DONATION_PRODUCT_ID: 'price_1' }, 'prod_'],
    [{ STRIPE_PORTAL_CONFIGURATION_ID: 'pc_1' }, 'bpc_'],
    [{ STRIPE_PORTAL_LOGIN_URL: 'billing.stripe.com/p/login' }, 'https://'],
  ])('meldet ungültige Werte (%o)', (env, fragment) => {
    expect(problemsOf(env as Record<string, string>).join(' ')).toContain(fragment);
  });
});
