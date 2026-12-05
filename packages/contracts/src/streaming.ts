import { z } from 'zod';
import type { UserRef, WatchProvider, WatchProviders } from './index.js';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(new Date(value + 'T00:00:00Z').getTime()), 'Ungültiges Datum');

/** Own streaming subscriptions; no credentials, only TMDB provider IDs and an optional end. */
export const streamingInput = z
  .object({
    subscriptions: z
      .array(
        z
          .object({
            providerId: z.number().int().positive().max(1_000_000),
            /** Last day the subscription can be used (inclusive); null = no planned end. */
            endsOn: day.nullable().default(null),
            /** Own monthly price in minor units (cents); null = not entered. */
            priceCents: z.number().int().min(0).max(100000).nullable().default(null),
            currency: z
              .string()
              .regex(/^[A-Z]{3}$/)
              .nullable()
              .default(null),
          })
          .strict()
          .refine((item) => (item.priceCents === null) === (item.currency === null), {
            message: 'Preis und Währung gehören zusammen.',
          }),
      )
      .max(40)
      .refine(
        (items) => new Set(items.map((item) => item.providerId)).size === items.length,
        'Jeder Dienst nur einmal.',
      ),
  })
  .strict();
export type StreamingInput = z.infer<typeof streamingInput>;

/**
 * Confirms the streaming country (ISO 3166-1 alpha-2). Always an explicit user choice: the
 * browser may suggest one from device signals, but nothing is derived or stored silently.
 */
export const streamingRegionInput = z.object({ region: z.string().regex(/^[A-Z]{2}$/) }).strict();

export interface StreamingSubscription extends WatchProvider {
  endsOn: string | null;
  priceCents: number | null;
  currency: string | null;
  /** Derived from `endsOn` and today in the user's time zone. */
  active: boolean;
}
/**
 * `store`: only ever seen as rent/buy offer in this country (e.g. "Amazon Video"), so it never
 * counts as subscription. `unknown`: not enough data yet. Derived from stored title data.
 */
export type ProviderKind = 'subscription' | 'store' | 'unknown';
export interface StreamingProviderOption extends WatchProvider {
  kind: ProviderKind;
}
/** Thresholds: a store needs this many rent/buy sightings and no subscription sighting. */
export const STORE_MIN_SIGHTINGS = 5;
export function providerKind(sightings: { s: number; t: number } | undefined): ProviderKind {
  if (!sightings) return 'unknown';
  if (sightings.s > 0) return 'subscription';
  return sightings.t >= STORE_MIN_SIGHTINGS ? 'store' : 'unknown';
}

export interface StreamingSettings {
  /** Whether TMDB provider data is available at all. */
  configured: boolean;
  /** Effective country of all availability data for this account. */
  region: string;
  /** The confirmed country; null = not confirmed yet (`defaultRegion` applies meanwhile). */
  regionSetting: string | null;
  /** Server default region. */
  defaultRegion: string;
  subscriptions: StreamingSubscription[];
  /** Who sees the own subscriptions on title pages: accepted friends or nobody. */
  visibility: StreamingVisibility;
}
export const streamingVisibilities = ['FOLLOWERS', 'PRIVATE'] as const;
export type StreamingVisibility = (typeof streamingVisibilities)[number];
export const streamingVisibilityInput = z
  .object({ visibility: z.enum(streamingVisibilities) })
  .strict();
/** A friend who can watch a title with own subscriptions (in the friend's country). */
export interface FriendStreamingItem {
  user: UserRef;
  region: string;
  providers: { id: number; name: string; logoPath: string | null; shared: boolean }[];
}
export interface FriendStreaming {
  items: FriendStreamingItem[];
  /** Friends sharing their subscriptions; 0 = nothing to show. */
  sharing: number;
}

/** `today` is the user's local calendar day as YYYY-MM-DD. */
export function subscriptionActive(endsOn: string | null, today: string): boolean {
  return endsOn === null || endsOn >= today;
}

/**
 * Own availability of a title. Only flat-rate and free offers count as "included";
 * rent/buy never do. `unknown` when no regional provider data exists.
 */
export type OwnStreaming =
  { status: 'unknown' } | { status: 'none' } | { status: 'available'; providers: WatchProvider[] };

export function ownStreaming(
  providers: WatchProviders | null | undefined,
  activeIds: ReadonlySet<number>,
): OwnStreaming {
  if (!providers) return { status: 'unknown' };
  const included = [...providers.flatrate, ...providers.free];
  if (!included.length && !providers.rent.length && !providers.buy.length)
    return { status: 'unknown' };
  const seen = new Set<number>();
  const matches = included.filter(
    (item) => activeIds.has(item.id) && !seen.has(item.id) && seen.add(item.id),
  );
  return matches.length ? { status: 'available', providers: matches } : { status: 'none' };
}

/** Currencies offered for subscription prices. */
export const subscriptionCurrencies = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'CAD',
  'AUD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'JPY',
  'BRL',
  'MXN',
  'INR',
] as const;
/**
 * "Is my subscription worth it?" for one active subscription. Usage is an estimate: dated own
 * viewings of titles that the current availability data lists in this subscription (split
 * evenly when several own subscriptions offer the same title).
 */
export interface SubscriptionValue {
  provider: WatchProvider;
  priceCents: number | null;
  currency: string | null;
  minutes: number;
  views: number;
  /** Latest attributed viewing within the last year. */
  lastUsed: string | null;
  /** Tracked titles (planned, watching, paused) available there. */
  waiting: number;
  costPerHourCents: number | null;
  /** By hours in the period: ≥ 10 great, ≥ 3 ok, below low, none unused (currency-independent). */
  verdict: 'great' | 'ok' | 'low' | 'unused';
}
export interface StreamingValueReport {
  region: string;
  days: number;
  services: SubscriptionValue[];
  /** Watched minutes in the period not attributable to any own subscription. */
  unassignedMinutes: number;
  /** Services you do not have where most tracked titles are waiting. */
  rotation: { provider: WatchProvider; waiting: number; posters: (string | null)[] }[];
}
