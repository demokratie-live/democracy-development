import { describe, it, expect, vi } from 'vitest';
import type Stripe from 'stripe';
import { findOwnSubscription, hashDonorKey, readDonorCredentials } from '../donorKey';
import { testDonor } from './helpers';

const donor = testDonor(7, 'sub_1');
const stored = (metadata: Record<string, string> | null) => ({ id: 'sub_1', metadata });
const ownMetadata = { source: 'democracy-app', interval: 'monthly', key_hash: donor.keyHash };

const stripeWith = (retrieve: () => Promise<unknown>) => {
  const spy = vi.fn(retrieve);
  return { stripe: { subscriptions: { retrieve: spy } } as unknown as Stripe, spy };
};

describe('hashDonorKey', () => {
  it('bildet SHA-256 über die 32 Schlüssel-Bytes', () => {
    expect(hashDonorKey(donor.headers.authorization)).toBe(donor.keyHash);
  });

  it.each([
    undefined,
    '',
    'DonorKey ',
    'DonorKey kurz',
    `Bearer ${donor.key}`,
    `DonorKey ${donor.key}A`,
    `DonorKey ${donor.key.slice(0, 42)}=`,
  ])('lehnt %s ab', (header) => {
    expect(() => hashDonorKey(header)).toThrow(expect.objectContaining({ code: 'invalid_donor_key' }));
  });
});

describe('readDonorCredentials', () => {
  it('liest Schlüssel und Abo-Nummer aus den Headern, die Abo-Nummer ist optional', () => {
    expect(readDonorCredentials(donor.headers)).toEqual({ keyHash: donor.keyHash, subscriptionId: 'sub_1' });
    expect(readDonorCredentials(testDonor(7).headers).subscriptionId).toBeNull();
  });

  it.each(['cus_1', 'sub_', 'sub_1/../x', 'sub_1 sub_2', `sub_${'x'.repeat(300)}`])(
    'lehnt die Abo-Nummer %s ab',
    (id) => {
      expect(() => readDonorCredentials(testDonor(7, id).headers)).toThrow(
        expect.objectContaining({ code: 'invalid_request' }),
      );
    },
  );
});

describe('findOwnSubscription', () => {
  const credentials = { keyHash: donor.keyHash, subscriptionId: 'sub_1' };

  it('liefert das Abo nur, wenn der Hash passt', async () => {
    const { stripe, spy } = stripeWith(async () => stored(ownMetadata));
    expect(await findOwnSubscription(stripe, credentials, ['latest_invoice'])).toMatchObject({ id: 'sub_1' });
    expect(spy).toHaveBeenCalledWith('sub_1', { expand: ['latest_invoice'] });
    expect(await findOwnSubscription(stripe, { ...credentials, keyHash: testDonor(8).keyHash })).toBeNull();
  });

  it.each([
    ['fremde Herkunft (DonorBox)', {}],
    ['ohne Metadaten', null],
    ['ohne Hash', { source: 'democracy-app', interval: 'monthly' }],
    ['leerer Hash', { ...ownMetadata, key_hash: '' }],
    ['Hash-Anfang', { ...ownMetadata, key_hash: donor.keyHash.slice(0, 10) }],
    ['andere Quelle mit richtigem Hash', { ...ownMetadata, source: 'donorbox' }],
  ])('behandelt ein Abo als unbekannt: %s', async (_name, metadata) => {
    const { stripe } = stripeWith(async () => stored(metadata as Record<string, string> | null));
    expect(await findOwnSubscription(stripe, credentials)).toBeNull();
  });

  it('behandelt eine unbekannte Abo-Nummer wie eine fremde, reicht andere Stripe-Fehler aber weiter', async () => {
    const missing = stripeWith(async () => Promise.reject({ code: 'resource_missing' }));
    expect(await findOwnSubscription(missing.stripe, credentials)).toBeNull();

    const down = stripeWith(async () => Promise.reject({ type: 'StripeConnectionError' }));
    await expect(findOwnSubscription(down.stripe, credentials)).rejects.toMatchObject({
      type: 'StripeConnectionError',
    });
  });

  it('fragt Stripe ohne Abo-Nummer nicht', async () => {
    const { stripe, spy } = stripeWith(async () => stored(ownMetadata));
    expect(await findOwnSubscription(stripe, { ...credentials, subscriptionId: null })).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});
