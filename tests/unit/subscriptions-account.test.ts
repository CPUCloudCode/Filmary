import { describe, expect, it } from 'vitest';
import { providerKind, STORE_MIN_SIGHTINGS } from '../../packages/contracts/src/index.js';
import { watchProviderSnapshot } from '../../packages/metadata/src/index.js';
import { deviceLabel } from '../../apps/api/src/auth/device.js';
import { matchesSearchDetail } from '../../apps/api/src/catalog/filters.js';
import { subscriptionAlternative } from '../../apps/web/src/components/planning/streaming.js';

const offer = (provider_id: number, provider_name = 'P' + provider_id) => ({
  provider_id,
  provider_name,
  logo_path: null,
  display_priority: 1,
});

describe('availability snapshot', () => {
  it('keeps subscription/free and rent/buy ids per country', () => {
    expect(
      watchProviderSnapshot({
        DE: {
          flatrate: [offer(8)],
          ads: [offer(300)],
          rent: [offer(10), offer(8)],
          buy: [offer(10)],
        },
        US: { buy: [offer(2)] },
        XX1: { flatrate: [offer(1)] },
        AT: {},
      }),
    ).toEqual({ DE: { s: [8, 300], t: [10] }, US: { s: [], t: [2] } });
  });
});

describe('rent/buy shop detection', () => {
  it('needs enough rent/buy sightings and never a subscription sighting', () => {
    expect(providerKind(undefined)).toBe('unknown');
    expect(providerKind({ s: 1, t: 400 })).toBe('subscription');
    expect(providerKind({ s: 0, t: STORE_MIN_SIGHTINGS })).toBe('store');
    expect(providerKind({ s: 0, t: STORE_MIN_SIGHTINGS - 1 })).toBe('unknown');
  });
  it('suggests the same-brand subscription', () => {
    const options = [
      { id: 10, name: 'Amazon Video', logoPath: null, kind: 'store' as const },
      { id: 2100, name: 'Amazon Prime Video with Ads', logoPath: null, kind: 'unknown' as const },
      { id: 9, name: 'Amazon Prime Video', logoPath: null, kind: 'subscription' as const },
      { id: 2, name: 'Apple TV Store', logoPath: null, kind: 'store' as const },
      { id: 350, name: 'Apple TV', logoPath: null, kind: 'subscription' as const },
      { id: 68, name: 'Microsoft Store', logoPath: null, kind: 'store' as const },
    ];
    expect(subscriptionAlternative(options[0]!, options)?.id).toBe(9);
    expect(subscriptionAlternative(options[3]!, options)?.id).toBe(350);
    expect(subscriptionAlternative(options[5]!, options)).toBeNull();
  });
});

describe('search detail filter for own subscriptions', () => {
  const title = {
    id: 1,
    vote_average: 7,
    'watch/providers': { results: { DE: { flatrate: [offer(8)], rent: [offer(10)] } } },
  } as unknown as Parameters<typeof matchesSearchDetail>[0];
  const input = { providers: [10] } as unknown as Parameters<typeof matchesSearchDetail>[1];
  it('counts rent/buy for the general provider filter, but not for "mine"', () => {
    expect(matchesSearchDetail(title, input, 'DE')).toBe(true);
    expect(matchesSearchDetail(title, input, 'DE', true)).toBe(false);
    expect(matchesSearchDetail(title, { ...input, providers: [8] }, 'DE', true)).toBe(true);
    expect(matchesSearchDetail(title, { ...input, providers: [8] }, 'US', true)).toBe(false);
  });
});

describe('device label', () => {
  it('keeps only browser and system', () => {
    expect(
      deviceLabel(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36 Edg/141.0',
      ),
    ).toBe('Edge · Windows');
    expect(
      deviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari · iOS');
    expect(
      deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'),
    ).toBe('Firefox · Linux');
    expect(deviceLabel(undefined)).toBe('');
  });
});
