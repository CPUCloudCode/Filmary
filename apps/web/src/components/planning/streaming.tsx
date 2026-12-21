'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CircleHelp,
  ExternalLink,
  Globe2,
  MonitorPlay,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  Button,
  Popover,
  PopoverContent,
  PopoverPortal,
  PopoverTrigger,
  Select,
} from '@taleshelf/ui';
import {
  ownStreaming,
  subscriptionCurrencies,
  type FriendStreaming,
  type StreamingInput,
  type StreamingSettings,
  type WatchProvider,
  type StreamingProviderOption,
  type WatchProviders,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { tmdbImage } from '../../lib/format';
import {
  browserRegionSignals,
  suggestRegion,
  type RegionSuggestion,
} from '../../lib/region-suggestion';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { CalendarField } from '../shared/forms/fields';
import { useToast } from '../shared/feedback/toast';
import { Avatar } from '../shared/media/media';

/** Own subscriptions; only loaded when signed in. */
export function useStreaming() {
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['streaming', session.user?.id],
    enabled: !!session.user,
    staleTime: 300000,
    queryFn: () => api<StreamingSettings>('/me/streaming'),
  });
  const activeIds = useMemo(
    () => new Set((query.data?.subscriptions ?? []).filter((s) => s.active).map((s) => s.id)),
    [query.data],
  );
  return { ...query, activeIds };
}

export function ProviderLogo({ provider, size = 28 }: { provider: WatchProvider; size?: number }) {
  const src = tmdbImage(provider.logoPath, 'w92');
  // Inline size: logos sit inside poster tiles/cards whose generic `img` rules fill the box.
  return src ? (
    <img
      className="provider-logo"
      src={src}
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
      loading="lazy"
      decoding="async"
    />
  ) : (
    <span
      className="provider-logo is-text"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {provider.name.slice(0, 2)}
    </span>
  );
}

/** Compact "available in your subscription" badge for poster tiles and cards. */
export function OwnProviderBadge({ providers }: { providers: WatchProvider[] | null | undefined }) {
  const { t } = useI18n();
  if (!providers?.length) return null;
  const names = providers.map((item) => item.name).join(', ');
  return (
    <span className="own-provider-badge" title={t('streaming.tileAria', { names })}>
      {providers.slice(0, 2).map((item) => (
        <ProviderLogo key={item.id} provider={item} size={20} />
      ))}
      <span className="sr-only">{t('streaming.tileAria', { names })}</span>
    </span>
  );
}

/**
 * Small dialog that opens on hover (mouse), tap/click (touch) and keyboard focus + Enter.
 * The content stays open while the pointer moves into it, so its links are usable.
 */
function HoverCard({
  trigger,
  label,
  className,
  children,
}: {
  trigger: React.ReactNode;
  label: string;
  className: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const pointer = useRef<string>('');
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const hover = (next: boolean) => (event: React.PointerEvent) => {
    pointer.current = event.pointerType;
    if (event.pointerType !== 'mouse') return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(next), next ? 120 : 200);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={className}
          aria-label={label}
          onPointerEnter={hover(true)}
          onPointerLeave={hover(false)}
          onClick={(event) => {
            // A mouse click on an already hover-opened card keeps it open instead of toggling.
            if (pointer.current === 'mouse' && open) event.preventDefault();
          }}
        >
          {trigger}
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={16}
          className="streaming-card"
          aria-label={label}
          onPointerEnter={hover(true)}
          onPointerLeave={hover(false)}
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          {children}
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

function ProviderRow({ items, kinds }: { items: WatchProvider[]; kinds?: Map<number, string> }) {
  return (
    <ul className="streaming-card-list">
      {items.map((item) => (
        <li key={item.id}>
          <ProviderLogo provider={item} size={28} />
          <span>{item.name}</span>
          {kinds?.get(item.id) && <small>{kinds.get(item.id)}</small>}
        </li>
      ))}
    </ul>
  );
}

/** Secondary offers in the dialog: logos only (name on hover), so the card stays short. */
function ProviderLogos({ items }: { items: WatchProvider[] }) {
  return (
    <ul className="streaming-card-logos">
      {items.map((item) => (
        <li key={item.id} title={item.name}>
          <ProviderLogo provider={item} size={28} />
          <span className="sr-only">{item.name}</span>
        </li>
      ))}
    </ul>
  );
}

/** Title page: what the own active subscriptions say about this title, with details on hover. */
export function OwnStreamingNotice({
  providers,
  type,
  title,
}: {
  providers: WatchProviders | null;
  type: 'MOVIE' | 'TV';
  title: string;
}) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const streaming = useStreaming();
  if (!session.user || !streaming.data) return null;
  if (!streaming.data.configured) return null;
  if (!streaming.activeIds.size)
    return (
      <Link href="/settings?section=streaming" className="own-streaming is-setup">
        <MonitorPlay size={14} aria-hidden="true" /> {t('streaming.setup')}
      </Link>
    );
  const own = ownStreaming(providers, streaming.activeIds);
  const country = f.region(streaming.data.region) ?? streaming.data.region;
  const footer = (
    <div className="streaming-card-footer">
      <span>{t('streaming.cardSource', { country })}</span>
      <span className="streaming-card-links">
        {providers?.link && (
          <a href={providers.link} target="_blank" rel="noreferrer">
            {t('streaming.allOffers')} <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
        <Link href="/settings?section=streaming">{t('streaming.manage')}</Link>
      </span>
    </div>
  );
  if (own.status === 'available') {
    const free = new Set(providers?.free.map((item) => item.id));
    const kinds = new Map(
      own.providers.map((item) => [
        item.id,
        free.has(item.id) && !providers?.flatrate.some((offer) => offer.id === item.id)
          ? t('streaming.kindFree')
          : t('streaming.kindFlatrate'),
      ]),
    );
    const names = own.providers.map((item) => item.name).join(', ');
    const single = own.providers.length === 1;
    return (
      <HoverCard
        className={'own-streaming is-available' + (single ? '' : ' is-icons')}
        label={t('streaming.tileAria', { names })}
        trigger={
          <>
            {own.providers.slice(0, 6).map((item) => (
              <ProviderLogo key={item.id} provider={item} size={single ? 22 : 26} />
            ))}
            {single && <span className="own-streaming-name">{own.providers[0]!.name}</span>}
            {own.providers.length > 6 && (
              <span className="own-streaming-more">+{own.providers.length - 6}</span>
            )}
          </>
        }
      >
        <h3>
          <Check size={15} strokeWidth={3} aria-hidden="true" /> {t('streaming.cardAvailableTitle')}
        </h3>
        <p>{t('streaming.cardAvailableText', { title, country })}</p>
        <ProviderRow items={own.providers} kinds={kinds} />
        {type === 'TV' && <p className="streaming-card-note">{t('streaming.seriesNote')}</p>}
        {footer}
      </HoverCard>
    );
  }
  const others = (providers?.flatrate ?? []).slice(0, 10);
  const rentBuy = [
    ...new Map([...(providers?.rent ?? []), ...(providers?.buy ?? [])].map((p) => [p.id, p])),
  ]
    .map(([, item]) => item)
    .slice(0, 10);
  const unknown = own.status === 'unknown';
  return (
    <HoverCard
      className={'own-streaming is-' + own.status}
      label={t(unknown ? 'streaming.unknown' : 'streaming.notIncluded')}
      trigger={
        <>
          {unknown ? (
            <CircleHelp size={14} aria-hidden="true" />
          ) : (
            <X size={14} aria-hidden="true" />
          )}
          {t(unknown ? 'streaming.unknown' : 'streaming.notIncluded')}
        </>
      }
    >
      <h3>{t(unknown ? 'streaming.cardUnknownTitle' : 'streaming.cardNoneTitle')}</h3>
      <p>
        {t(unknown ? 'streaming.cardUnknownText' : 'streaming.cardNoneText', { title, country })}
      </p>
      {!unknown && others.length > 0 && (
        <>
          <h4>{t('streaming.cardOtherSubs')}</h4>
          <ProviderLogos items={others} />
        </>
      )}
      {!unknown && rentBuy.length > 0 && (
        <>
          <h4>{t('streaming.cardRentBuy')}</h4>
          <ProviderLogos items={rentBuy} />
        </>
      )}
      {footer}
    </HoverCard>
  );
}

/**
 * Streaming country: confirmed value, a local suggestion (device time zone / browser language)
 * and the confirm action. Until confirmed, the server default applies and the user is asked.
 */
function useStreamingCountry() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const streaming = useStreaming();
  const regions = useQuery({
    queryKey: ['streaming-regions'],
    enabled: !!session.user,
    staleTime: 86400000,
    queryFn: () => api<{ items: string[] }>('/me/streaming/regions'),
  });
  const [suggestion, setSuggestion] = useState<RegionSuggestion | null>(null);
  const defaultRegion = streaming.data?.defaultRegion;
  useEffect(() => {
    if (!regions.data?.items.length || !defaultRegion) return;
    setSuggestion(
      suggestRegion({
        ...browserRegionSignals(),
        supported: new Set(regions.data.items),
        fallback: defaultRegion,
      }),
    );
  }, [regions.data, defaultRegion]);
  const options = useMemo(
    () =>
      (regions.data?.items ?? [])
        .map((code) => ({ value: code, label: f.region(code) ?? code }))
        .sort((a, b) => String(a.label).localeCompare(String(b.label))),
    [regions.data, f],
  );
  const [busy, setBusy] = useState(false);
  async function confirm(region: string) {
    setBusy(true);
    try {
      const next = await api<StreamingSettings>(
        '/me/streaming/region',
        { method: 'PUT', body: JSON.stringify({ region }) },
        session.csrfToken,
      );
      client.setQueryData(['streaming', session.user?.id], next);
      // Everything with country-specific availability is refreshed.
      await Promise.all(
        ['media', 'continue', 'tonight', 'streaming-providers', 'catalog-pages', 'library'].map(
          (key) => client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast(t('streaming.confirmSaved', { country: f.region(region) ?? region }));
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }
  return {
    ready: !!streaming.data?.configured && !!regions.data?.items.length && !!suggestion,
    confirmed: streaming.data?.regionSetting ?? null,
    region: streaming.data?.region,
    suggestion,
    options,
    confirm,
    busy,
  };
}

const suggestionHints = {
  timezone: 'streaming.confirmHintTimezone',
  language: 'streaming.confirmHintLanguage',
  default: 'streaming.confirmHintDefault',
} as const;

/**
 * `compact`: one-time question in the title page action column until the country is
 * confirmed ("later" hides it for this browser session). `settings`: the country block.
 */
export function StreamingCountry({ variant }: { variant: 'compact' | 'settings' }) {
  const { t, f } = useI18n();
  const { session } = useSession();
  const country = useStreamingCountry();
  const [changing, setChanging] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [later, setLater] = useState(true);
  const laterKey = 'taleshelf-region-later-' + session.user?.id;
  useEffect(() => {
    try {
      setLater(sessionStorage.getItem(laterKey) === '1');
    } catch {
      setLater(false);
    }
  }, [laterKey]);
  if (!session.user || !country.ready || !country.suggestion) return null;
  const unconfirmed = country.confirmed === null;
  const proposed = country.confirmed ?? country.suggestion.region;
  const value = selected ?? proposed;
  const name = (code: string) => f.region(code) ?? code;
  const hint = t(suggestionHints[country.suggestion.source]);

  if (variant === 'compact') {
    if (!unconfirmed || later) return null;
    return (
      <div className="region-confirm" role="group" aria-labelledby="region-confirm-title">
        <button
          type="button"
          className="region-confirm-close"
          aria-label={t('streaming.confirmLater')}
          title={t('streaming.confirmLater')}
          onClick={() => {
            setLater(true);
            try {
              sessionStorage.setItem(laterKey, '1');
            } catch {
              /* Hidden for this page view only. */
            }
          }}
        >
          <X size={14} />
        </button>
        <p id="region-confirm-title" className="region-confirm-title">
          <Globe2 size={14} aria-hidden="true" /> {t('streaming.confirmTitle')}
        </p>
        {changing ? (
          <Select
            id="region-confirm-select"
            label={t('streaming.country')}
            value={value}
            onValueChange={setSelected}
            options={country.options}
          />
        ) : (
          <p className="region-confirm-country">{name(value)}</p>
        )}
        <p className="region-confirm-hint" title={t('streaming.confirmWhy')}>
          {changing ? t('streaming.confirmWhy') : hint}
        </p>
        <div className="region-confirm-actions">
          <Button size="sm" disabled={country.busy} onClick={() => void country.confirm(value)}>
            {changing ? t('streaming.confirmApply') : t('streaming.confirmYes')}
          </Button>
          {!changing && (
            <button type="button" className="text-button small" onClick={() => setChanging(true)}>
              {t('streaming.confirmChange')}
            </button>
          )}
        </div>
      </div>
    );
  }

  // Unconfirmed: confirming the proposal is the action. Confirmed: only a different country.
  const canSave = unconfirmed || value !== country.confirmed;
  return (
    <div className={'streaming-country' + (unconfirmed ? ' is-unconfirmed' : '')}>
      <div>
        <h3>
          <Globe2 size={15} aria-hidden="true" /> {t('streaming.country')}
          {unconfirmed && <span className="region-badge">{t('streaming.unconfirmed')}</span>}
        </h3>
        <p className="muted small">{t('streaming.countryText')}</p>
        {unconfirmed && <p className="region-confirm-hint">{hint}</p>}
      </div>
      <div className="streaming-country-controls">
        <Select
          id="streaming-country"
          label={t('streaming.country')}
          value={value}
          onValueChange={setSelected}
          options={country.options}
        />
        <Button
          variant={unconfirmed ? 'primary' : 'secondary'}
          disabled={country.busy || !canSave}
          onClick={() =>
            void country.confirm(value).then((ok) => {
              if (ok) setSelected(null);
            })
          }
        >
          {unconfirmed && selected === null
            ? t('streaming.confirmYes')
            : t('streaming.confirmApply')}
        </Button>
      </div>
      {country.region && (
        <p className="caption">{t('streaming.region', { region: name(country.region) })}</p>
      )}
    </div>
  );
}

type Draft = {
  provider: WatchProvider;
  endsOn: string | null;
  priceCents: number | null;
  currency: string | null;
};
/** Likely currency of a streaming country; only a default for the price field. */
function currencyFor(region: string) {
  const known: Record<string, string> = {
    GB: 'GBP',
    US: 'USD',
    CH: 'CHF',
    CA: 'CAD',
    AU: 'AUD',
    SE: 'SEK',
    NO: 'NOK',
    DK: 'DKK',
    PL: 'PLN',
    CZ: 'CZK',
    JP: 'JPY',
    BR: 'BRL',
    MX: 'MXN',
    IN: 'INR',
    LI: 'CHF',
  };
  return known[region] ?? 'EUR';
}

export function StreamingSettingsSection() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const settings = useStreaming();
  const [draft, setDraft] = useState<Draft[] | null>(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  // Services always follow the saved country, so a save validates against the same list.
  const effectiveRegion = settings.data?.region ?? '';
  const catalog = useQuery({
    queryKey: ['streaming-providers', effectiveRegion],
    enabled: !!effectiveRegion,
    staleTime: 3600000,
    queryFn: () =>
      api<{ configured: boolean; region: string; items: StreamingProviderOption[] }>(
        '/me/streaming/providers?region=' + effectiveRegion,
      ),
  });
  const offered = new Map(catalog.data?.items.map((item) => [item.id, item]));
  const saved = useMemo<Draft[]>(
    () =>
      (settings.data?.subscriptions ?? []).map(({ endsOn, priceCents, currency, ...provider }) => ({
        provider: { id: provider.id, name: provider.name, logoPath: provider.logoPath },
        endsOn,
        priceCents,
        currency,
      })),
    [settings.data],
  );
  useEffect(() => setDraft(null), [settings.data]);
  const current = draft ?? saved;
  const dirty = draft !== null;
  const chosen = new Set(current.map((item) => item.provider.id));
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: session.user?.timezone ?? 'Europe/Berlin',
  }).format(new Date());
  const term = filter.trim().toLowerCase();
  const offers = (catalog.data?.items ?? []).filter(
    (item) => !term || item.name.toLowerCase().includes(term),
  );
  // Rent/buy shops (e.g. "Amazon Video") never count as subscription: listed separately.
  const subscriptionOffers = offers.filter((item) => item.kind !== 'store');
  const storeOffers = offers.filter((item) => item.kind === 'store');
  function toggle(provider: WatchProvider) {
    setDraft(
      chosen.has(provider.id)
        ? current.filter((item) => item.provider.id !== provider.id)
        : [...current, { provider, endsOn: null, priceCents: null, currency: null }],
    );
  }
  async function save() {
    setBusy(true);
    try {
      const body: StreamingInput = {
        subscriptions: current.map((item) => ({
          providerId: item.provider.id,
          endsOn: item.endsOn,
          priceCents: item.priceCents,
          currency:
            item.priceCents === null ? null : (item.currency ?? currencyFor(effectiveRegion)),
        })),
      };
      const next = await api<StreamingSettings>(
        '/me/streaming',
        { method: 'PUT', body: JSON.stringify(body) },
        session.csrfToken,
      );
      client.setQueryData(['streaming', session.user?.id], next);
      await Promise.all(
        ['continue', 'tonight', 'catalog-pages', 'library', 'streaming-value'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast(t('streaming.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  const country = f.region(effectiveRegion) ?? effectiveRegion;
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="streaming-title">
      <div className="settings-intro">
        <h2 id="streaming-title">{t('streaming.title')}</h2>
        <p>{t('streaming.text')}</p>
      </div>
      <div className="streaming-settings">
        <StreamingCountry variant="settings" />
        <StreamingVisibilityField />
        <h3>{t('streaming.mine')}</h3>
        {settings.isPending ? (
          <div className="skeleton skeleton-block" />
        ) : current.length === 0 ? (
          <p className="muted small">{t('streaming.none')}</p>
        ) : (
          <ul className="subscription-list">
            {current.map((item) => {
              const active = item.endsOn === null || item.endsOn >= today;
              return (
                <li key={item.provider.id} className={active ? '' : 'is-ended'}>
                  <ProviderLogo provider={item.provider} size={36} />
                  <div className="subscription-main">
                    <strong>{item.provider.name}</strong>
                    <span className={'subscription-state' + (active ? ' is-active' : '')}>
                      {!item.endsOn
                        ? t('streaming.active')
                        : active
                          ? t('streaming.activeUntil', { date: f.date(item.endsOn) ?? item.endsOn })
                          : t('streaming.ended', { date: f.date(item.endsOn) ?? item.endsOn })}
                    </span>
                    {catalog.data?.items.length && !offered.has(item.provider.id) ? (
                      <span className="subscription-warning">
                        {t('streaming.notInRegion', { country })}
                      </span>
                    ) : null}
                    {offered.get(item.provider.id)?.kind === 'store' && (
                      <StoreWarning
                        store={item.provider}
                        options={catalog.data?.items ?? []}
                        chosen={chosen}
                        onReplace={(alternative) =>
                          setDraft(
                            current.map((entry) =>
                              entry.provider.id === item.provider.id
                                ? { ...entry, provider: alternative }
                                : entry,
                            ),
                          )
                        }
                      />
                    )}
                  </div>
                  <div className="subscription-end">
                    <span className="field-label" aria-hidden="true">
                      {t('streaming.endsOn')}
                    </span>
                    <CalendarField
                      id={'streaming-end-' + item.provider.id}
                      value={item.endsOn ?? ''}
                      onValueChange={(value) =>
                        setDraft(
                          current.map((entry) =>
                            entry.provider.id === item.provider.id
                              ? { ...entry, endsOn: value || null }
                              : entry,
                          ),
                        )
                      }
                    />
                  </div>
                  <div className="subscription-price">
                    <label className="field-label" htmlFor={'streaming-price-' + item.provider.id}>
                      {t('streaming.price')}
                    </label>
                    <div className="subscription-price-row">
                      <input
                        id={'streaming-price-' + item.provider.id}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={1000}
                        step={0.01}
                        value={item.priceCents === null ? '' : item.priceCents / 100}
                        onChange={(event) => {
                          const value = event.target.value.trim();
                          const amount = value === '' ? null : Number(value.replace(',', '.'));
                          if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return;
                          setDraft(
                            current.map((entry) =>
                              entry.provider.id === item.provider.id
                                ? {
                                    ...entry,
                                    priceCents:
                                      amount === null
                                        ? null
                                        : Math.min(100000, Math.round(amount * 100)),
                                    currency:
                                      amount === null
                                        ? null
                                        : (entry.currency ?? currencyFor(effectiveRegion)),
                                  }
                                : entry,
                            ),
                          );
                        }}
                      />
                      <Select
                        label={t('streaming.currency')}
                        value={item.currency ?? currencyFor(effectiveRegion)}
                        onValueChange={(currency) =>
                          setDraft(
                            current.map((entry) =>
                              entry.provider.id === item.provider.id
                                ? { ...entry, currency }
                                : entry,
                            ),
                          )
                        }
                      >
                        {subscriptionCurrencies.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => toggle(item.provider)}
                    aria-label={t('streaming.removeAria', { name: item.provider.name })}
                  >
                    <X size={16} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="settings-actions">
          <Button onClick={() => void save()} disabled={!dirty || busy}>
            {t('streaming.save')}
          </Button>
          {dirty && <span className="field-hint">{t('streaming.unsaved')}</span>}
        </div>
        <h3>{t('streaming.add')}</h3>
        {catalog.isPending ? (
          <div className="skeleton skeleton-block" />
        ) : !catalog.data?.items.length ? (
          <p className="muted small">{t('streaming.unavailable')}</p>
        ) : (
          <>
            <label className="input-icon provider-search">
              <Search size={15} aria-hidden="true" />
              <span className="sr-only">{t('streaming.search')}</span>
              <input
                type="search"
                value={filter}
                placeholder={t('streaming.search')}
                onChange={(event) => setFilter(event.target.value)}
              />
            </label>
            {offers.length === 0 ? (
              <p className="muted small">{t('streaming.noMatch')}</p>
            ) : (
              <>
                {subscriptionOffers.length > 0 && (
                  <ul className="provider-picker">
                    {subscriptionOffers.map((item) => (
                      <PickerOption
                        key={item.id}
                        item={item}
                        on={chosen.has(item.id)}
                        onToggle={() => toggle(item)}
                      />
                    ))}
                  </ul>
                )}
                {storeOffers.length > 0 && (
                  <details className="store-group" open={!!term}>
                    <summary>{t('streaming.storeGroup', { count: storeOffers.length })}</summary>
                    <p className="muted small">{t('streaming.storeGroupText')}</p>
                    <ul className="provider-picker is-stores">
                      {storeOffers.map((item) => (
                        <PickerOption
                          key={item.id}
                          item={item}
                          on={chosen.has(item.id)}
                          onToggle={() => toggle(item)}
                        />
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function PickerOption({
  item,
  on,
  onToggle,
}: {
  item: StreamingProviderOption;
  on: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const store = item.kind === 'store';
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        className={(on ? 'is-on' : '') + (store ? ' is-store' : '')}
        onClick={onToggle}
        title={store ? item.name + ' · ' + t('streaming.storeBadge') : item.name}
      >
        <ProviderLogo provider={item} size={32} />
        <span>
          {item.name}
          {store && <small>{t('streaming.storeBadge')}</small>}
        </span>
        {on ? (
          <Check size={14} strokeWidth={3} aria-hidden="true" />
        ) : (
          <Plus size={14} aria-hidden="true" />
        )}
      </button>
    </li>
  );
}

/**
 * Same-brand subscription for a rent/buy shop: "Amazon Video" -> "Amazon Prime Video",
 * "Apple TV Store" -> "Apple TV". First word match, subscriptions first, TMDB display order.
 */
export function subscriptionAlternative(
  store: WatchProvider,
  options: StreamingProviderOption[],
): StreamingProviderOption | null {
  const brand = (name: string) => name.toLowerCase().split(/\s+/)[0]?.replace(/\+$/, '') ?? '';
  const target = brand(store.name);
  if (!target) return null;
  const candidates = options.filter(
    (item) => item.id !== store.id && item.kind !== 'store' && brand(item.name) === target,
  );
  return candidates.find((item) => item.kind === 'subscription') ?? candidates[0] ?? null;
}

function StoreWarning({
  store,
  options,
  chosen,
  onReplace,
}: {
  store: WatchProvider;
  options: StreamingProviderOption[];
  chosen: ReadonlySet<number>;
  onReplace: (alternative: WatchProvider) => void;
}) {
  const { t } = useI18n();
  const alternative = subscriptionAlternative(store, options);
  return (
    <span className="subscription-warning is-store">
      {t('streaming.storeWarning')}
      {alternative && !chosen.has(alternative.id) && (
        <button type="button" className="text-button small" onClick={() => onReplace(alternative)}>
          {t('streaming.storeReplace', { name: alternative.name })}
        </button>
      )}
    </span>
  );
}

/** Who sees the own subscriptions on title pages; saved right away. */
function StreamingVisibilityField() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const settings = useStreaming();
  const [busy, setBusy] = useState(false);
  if (!settings.data) return null;
  async function change(value: string) {
    setBusy(true);
    try {
      const next = await api<StreamingSettings>(
        '/me/streaming/visibility',
        { method: 'PUT', body: JSON.stringify({ visibility: value }) },
        session.csrfToken,
      );
      client.setQueryData(['streaming', session.user?.id], next);
      toast(t('fs.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="field streaming-visibility">
      <label htmlFor="streaming-visibility">{t('fs.visibility')}</label>
      <Select
        id="streaming-visibility"
        value={settings.data.visibility}
        disabled={busy}
        onValueChange={(value) => void change(value)}
      >
        <option value="FOLLOWERS">{t('fs.visFriends')}</option>
        <option value="PRIVATE">{t('fs.visPrivate')}</option>
      </Select>
      <span className="caption">{t('fs.visibilityHint')}</span>
    </div>
  );
}

/**
 * Friends who can watch the title with their own subscriptions (in their country), services you
 * share first: watch together at theirs or both on the same service.
 */
export function FriendsStreaming({ mediaId, title }: { mediaId: string; title: string }) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['friend-streaming', mediaId, session.user?.id],
    enabled: !!session.user,
    staleTime: 300000,
    queryFn: () => api<FriendStreaming>('/me/streaming/friends/' + mediaId),
  });
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  const shared = items.filter((item) => item.providers.some((provider) => provider.shared));
  const names = items.map((item) => item.user.displayName).join(', ');
  return (
    <HoverCard
      className="friend-streaming"
      label={t('fs.aria', { names })}
      trigger={
        <>
          <span className="friend-streaming-avatars" aria-hidden="true">
            {items.slice(0, 3).map((item) => (
              <Avatar
                key={item.user.username}
                name={item.user.displayName}
                src={item.user.avatarUrl}
                size="xs"
              />
            ))}
          </span>
          <span className="friend-streaming-text">{tp('fs.trigger', items.length)}</span>
        </>
      }
    >
      <h3>
        <Users size={15} aria-hidden="true" /> {t('fs.title')}
      </h3>
      <p>{shared.length ? t('fs.textShared', { title }) : t('fs.text', { title })}</p>
      <ul className="friend-streaming-list">
        {items.map((item) => (
          <li key={item.user.username}>
            <Link href={'/u/' + item.user.username} className="friend-streaming-person">
              <Avatar name={item.user.displayName} src={item.user.avatarUrl} size="sm" />
              <span>{item.user.displayName}</span>
            </Link>
            <span className="friend-streaming-providers">
              {item.providers.map((provider) => (
                <span
                  key={provider.id}
                  className={'friend-streaming-provider' + (provider.shared ? ' is-shared' : '')}
                  title={
                    provider.shared ? t('fs.sharedHint', { name: provider.name }) : provider.name
                  }
                >
                  <ProviderLogo provider={provider} size={24} />
                  {provider.shared && (
                    <span className="friend-streaming-badge">{t('fs.both')}</span>
                  )}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <p className="streaming-card-note">{t('fs.note')}</p>
    </HoverCard>
  );
}
