import { describe, expect, it } from 'vitest';
import {
  ownStreaming,
  streamingInput,
  streamingRegionInput,
  subscriptionActive,
  type WatchProviders,
} from '../../packages/contracts/src/index.js';
import { suggestRegion } from '../../apps/web/src/lib/region-suggestion.js';

const netflix = { id: 8, name: 'Netflix', logoPath: '/n.png' };
const prime = { id: 9, name: 'Amazon Prime Video', logoPath: '/p.png' };
const joyn = { id: 304, name: 'Joyn', logoPath: null };
const appleRent = { id: 2, name: 'Apple TV', logoPath: '/a.png' };
const providers = (overrides: Partial<WatchProviders> = {}): WatchProviders => ({
  region: 'DE',
  link: null,
  flatrate: [],
  free: [],
  rent: [],
  buy: [],
  ...overrides,
});

describe('own streaming availability', () => {
  it('matches only flat-rate and free offers of active subscriptions', () => {
    const title = providers({ flatrate: [netflix, prime], free: [joyn], rent: [appleRent] });
    expect(ownStreaming(title, new Set([9, 304]))).toEqual({
      status: 'available',
      providers: [prime, joyn],
    });
  });
  it('never treats rent or buy as included', () => {
    const title = providers({ rent: [appleRent], buy: [appleRent] });
    expect(ownStreaming(title, new Set([2]))).toEqual({ status: 'none' });
  });
  it('says unknown instead of "not included" without provider data', () => {
    expect(ownStreaming(null, new Set([8]))).toEqual({ status: 'unknown' });
    expect(ownStreaming(providers(), new Set([8]))).toEqual({ status: 'unknown' });
  });
  it('lists a provider only once', () => {
    const title = providers({ flatrate: [netflix], free: [netflix] });
    expect(ownStreaming(title, new Set([8]))).toEqual({
      status: 'available',
      providers: [netflix],
    });
  });
});

describe('subscription end date', () => {
  it('is usable up to and including the end day', () => {
    expect(subscriptionActive(null, '2026-11-12')).toBe(true);
    expect(subscriptionActive('2026-11-12', '2026-11-12')).toBe(true);
    expect(subscriptionActive('2026-11-11', '2026-11-12')).toBe(false);
  });
  it('validates input and rejects duplicates or invalid dates', () => {
    expect(
      streamingInput.parse({ subscriptions: [{ providerId: 8 }] }).subscriptions[0]?.endsOn,
    ).toBeNull();
    for (const subscriptions of [
      [{ providerId: 8 }, { providerId: 8 }],
      [{ providerId: 8, endsOn: '2026-13-40' }],
      [{ providerId: 0 }],
      [{ providerId: 8, name: 'Injected' }],
    ])
      expect(streamingInput.safeParse({ subscriptions }).success).toBe(false);
  });
});

describe('availability country', () => {
  it('accepts only an explicit ISO country', () => {
    expect(streamingRegionInput.parse({ region: 'US' }).region).toBe('US');
    for (const region of ['us', 'USA', 'D', '', 'Europe/Berlin', null])
      expect(streamingRegionInput.safeParse({ region }).success).toBe(false);
    expect(streamingRegionInput.safeParse({ region: 'DE', extra: 1 }).success).toBe(false);
  });
});

describe('country suggestion from browser signals', () => {
  const supported = new Set(['DE', 'AT', 'CH', 'US', 'CA', 'IN', 'UA', 'GB']);
  const suggest = (timeZone: string | undefined, languages: string[] = []) =>
    suggestRegion({ timeZone, languages, supported, fallback: 'DE' });
  it('prefers the device time zone, including legacy aliases', () => {
    expect(suggest('America/Toronto', ['en-US'])).toEqual({ region: 'CA', source: 'timezone' });
    expect(suggest('America/New_York')).toEqual({ region: 'US', source: 'timezone' });
    expect(suggest('Europe/Vienna', ['de-DE'])).toEqual({ region: 'AT', source: 'timezone' });
    expect(suggest('Asia/Calcutta').region).toBe('IN');
    expect(suggest('Europe/Kiev').region).toBe('UA');
    expect(suggest('US/Eastern').region).toBe('US');
  });
  it('falls back to an explicit browser region, never to a bare language', () => {
    expect(suggest('UTC', ['de', 'de-CH'])).toEqual({ region: 'CH', source: 'language' });
    expect(suggest('Etc/GMT+3', ['en'])).toEqual({ region: 'DE', source: 'default' });
    expect(suggest(undefined, ['not a locale', 'en-GB'])).toEqual({
      region: 'GB',
      source: 'language',
    });
  });
  it('only suggests countries with availability data', () => {
    expect(suggest('Asia/Tokyo', ['ja-JP'])).toEqual({ region: 'DE', source: 'default' });
  });
});
