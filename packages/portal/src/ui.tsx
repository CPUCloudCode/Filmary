'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  LogIn,
  Search,
  TriangleAlert,
} from 'lucide-react';
import {
  ideaStatusLabels,
  staffRoleLabels,
  ticketPriorityLabels,
  ticketStatusLabels,
  type IdeaStatus,
  type SupportPerson,
  type TicketPriority,
  type TicketStatus,
} from '@taleshelf/contracts';
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger, Select } from '@taleshelf/ui';
import { PortalLink, useAppAsset } from './links';
import { useOptionalSupport } from './session';
import { usePortalI18n, useT } from './i18n';
import { roleTones } from './labels';

export function cx(...values: (string | false | null | undefined)[]) {
  return values.filter(Boolean).join(' ');
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <LoaderCircle className="sp-spin" size={size} aria-hidden="true" />;
}
export function Loading({ label, compact = false }: { label?: string; compact?: boolean }) {
  const t = useT();
  return (
    <div className={cx('sp-loading', compact && 'is-compact')} role="status">
      <Spinner /> {label ?? t('Wird geladen …')}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: Error; retry?: () => void }) {
  const { t, error: message } = usePortalI18n();
  return (
    <div className="sp-error-state" role="alert">
      <TriangleAlert size={18} />
      <div>
        <strong>{t('Das hat nicht geklappt.')}</strong>
        <span>{message(error)}</span>
      </div>
      {retry && (
        <button type="button" className="sp-btn sp-btn-ghost sp-btn-sm" onClick={retry}>
          {t('Erneut versuchen')}
        </button>
      )}
    </div>
  );
}
export function EmptyState({
  icon,
  title,
  text,
  action,
  compact = false,
}: {
  icon?: ReactNode;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx('sp-empty', compact && 'is-compact')}>
      {icon && <span className="sp-empty-icon">{icon}</span>}
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <header className="sp-page-header">
      <div>
        {back && (
          <PortalLink className="sp-back" href={back.href}>
            <ChevronLeft size={16} /> {back.label}
          </PortalLink>
        )}
        {eyebrow && <span className="sp-eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="sp-page-actions">{actions}</div>}
    </header>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    // The hint stays outside the <label> so it does not become part of the accessible name.
    <div className={cx('sp-field', className)}>
      <label className="sp-field-wrap">
        <span className="sp-field-label">{label}</span>
        {children}
      </label>
      {hint && <small className="sp-field-hint">{hint}</small>}
    </div>
  );
}

/** Deterministic hue per name so initials avatars stay recognisable. */
function hue(text: string) {
  let h = 0;
  for (const char of text) h = (h * 31 + char.charCodeAt(0)) % 360;
  return h;
}
export function Avatar({
  name,
  src,
  size = 32,
  className,
}: {
  name: string;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  const url = useAppAsset(src);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join('') || '?';
  return (
    <span
      className={cx('sp-avatar', className)}
      style={
        {
          width: size,
          height: size,
          fontSize: size * 0.38,
          '--hue': hue(name),
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      {url && !failed ? <img src={url} alt="" onError={() => setFailed(true)} /> : initials}
    </span>
  );
}

export function TicketStatusBadge({ status }: { status: TicketStatus | string }) {
  const t = useT();
  return (
    <span className={'sp-badge sp-tone-' + toneOfTicket(status)}>
      <i aria-hidden="true" />
      {t(ticketStatusLabels[status as TicketStatus] ?? status)}
    </span>
  );
}
export function toneOfTicket(status: string) {
  return (
    {
      OPEN: 'blue',
      TRIAGED: 'violet',
      IN_PROGRESS: 'amber',
      WAITING: 'orange',
      RESOLVED: 'green',
      CLOSED: 'neutral',
    }[status] ?? 'neutral'
  );
}
export function PriorityBadge({ priority }: { priority: TicketPriority | string }) {
  const t = useT();
  const bars = { LOW: 1, NORMAL: 2, HIGH: 3, URGENT: 4 }[priority] ?? 2;
  return (
    <span className={'sp-priority sp-priority-' + priority.toLowerCase()} title={t('Priorität')}>
      <span className="sp-priority-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <i key={n} data-on={n <= bars || undefined} />
        ))}
      </span>
      {t(ticketPriorityLabels[priority as TicketPriority] ?? priority)}
    </span>
  );
}
export function toneOfIdea(status: IdeaStatus) {
  return {
    REVIEW: 'blue',
    ACCEPTED: 'violet',
    DEVELOPING: 'amber',
    LIVE: 'green',
    DECLINED: 'neutral',
  }[status];
}
export function IdeaStatusBadge({ status }: { status: IdeaStatus }) {
  const t = useT();
  return (
    <span className={'sp-badge sp-tone-' + toneOfIdea(status)}>
      <i aria-hidden="true" />
      {t(ideaStatusLabels[status])}
    </span>
  );
}
export function RoleBadge({ role }: { role: string }) {
  const t = useT();
  return (
    <span
      className={
        'sp-role sp-role-' +
        (role === 'OWNER' ? 'admin' : role.toLowerCase()) +
        ' sp-tone-' +
        (roleTones[role] ?? 'violet')
      }
    >
      {t(staffRoleLabels[role as keyof typeof staffRoleLabels] ?? role)}
    </span>
  );
}

export function formatRelative(date: string | Date, intl = 'de-DE') {
  const relative = new Intl.RelativeTimeFormat(intl, { numeric: 'auto' });
  const diff = (new Date(date).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return intl.startsWith('de') ? 'gerade eben' : 'just now';
  if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 7) return relative.format(Math.round(diff / 86400), 'day');
  return new Intl.DateTimeFormat(intl, { dateStyle: 'medium' }).format(new Date(date));
}
export function Time({ date, relative: rel = false }: { date: string; relative?: boolean }) {
  const support = useOptionalSupport();
  const { intl } = usePortalI18n();
  const zone = support?.session.user?.timezone ?? 'Europe/Berlin';
  const full = new Intl.DateTimeFormat(intl, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  }).format(new Date(date));
  // Relative labels depend on "now"; render them after mount to avoid hydration drift.
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    if (rel) setNow(formatRelative(date, intl));
  }, [date, rel, intl]);
  return (
    <time dateTime={date} title={full}>
      {rel ? (now ?? full) : full}
    </time>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; count?: number }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="sp-segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && <span className="sp-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Pager({
  page,
  more,
  change,
}: {
  page: number;
  more: boolean;
  change: (n: number) => void;
}) {
  const t = useT();
  if (page === 1 && !more) return null;
  return (
    <nav className="sp-pager" aria-label={t('Seitennavigation')}>
      <button
        type="button"
        className="sp-btn sp-btn-ghost sp-btn-sm"
        disabled={page === 1}
        onClick={() => change(page - 1)}
      >
        <ChevronLeft size={16} /> {t('Zurück')}
      </button>
      <span>{t('Seite {page}', { page })}</span>
      <button
        type="button"
        className="sp-btn sp-btn-ghost sp-btn-sm"
        disabled={!more}
        onClick={() => change(page + 1)}
      >
        {t('Weiter')} <ChevronRight size={16} />
      </button>
    </nav>
  );
}

/** Asks once more before destructive actions, without a modal. */
export function ConfirmButton({
  children,
  confirm,
  onConfirm,
  label,
  className = 'sp-btn sp-btn-ghost sp-btn-sm',
}: {
  children: ReactNode;
  confirm?: string;
  /** Accessible name when the button only shows an icon. */
  label?: string;
  onConfirm: () => void;
  className?: string;
}) {
  const t = useT();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return armed ? (
    <button
      type="button"
      className="sp-btn sp-btn-sm sp-btn-danger"
      onClick={() => {
        setArmed(false);
        onConfirm();
      }}
    >
      {confirm ?? t('Wirklich?')}
    </button>
  ) : (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={label}
      onClick={() => setArmed(true)}
    >
      {children}
    </button>
  );
}

export function loginHref(returnTo: string) {
  return '/api/auth/login?returnTo=' + encodeURIComponent(returnTo);
}
export function LoginPrompt({
  title,
  text,
  returnTo,
}: {
  title?: string;
  text?: string;
  returnTo: string;
}) {
  const t = useT();
  return (
    <div className="sp-login-card">
      <span className="sp-empty-icon">
        <LogIn size={22} />
      </span>
      <strong>{title ?? t('Melde dich mit deinem TaleShelf-Konto an')}</strong>
      <p>
        {text ??
          t(
            'Support, Ideen und Abstimmungen nutzen dasselbe Konto wie TaleShelf. Du musst dich nicht neu registrieren.',
          )}
      </p>
      <a className="sp-btn sp-btn-primary" href={loginHref(returnTo)}>
        {t('Mit TaleShelf anmelden')}
      </a>
    </div>
  );
}

const EMPTY = '__empty__';
/**
 * Styled dropdown (Radix menu from @taleshelf/ui) instead of the native select, so options
 * look the same in every browser and theme. An empty string is a valid option value.
 */
export function Dropdown({
  label,
  value,
  onChange,
  options,
  disabled,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: ReactNode; icon?: ReactNode }[];
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={cx('sp-dropdown', className)}>
      <Select
        label={label}
        value={value === '' ? EMPTY : value}
        disabled={disabled}
        onValueChange={(next) => onChange(next === EMPTY ? '' : next)}
        options={options.map((o) => ({ ...o, value: o.value === '' ? EMPTY : o.value }))}
      />
    </div>
  );
}
/** Small coloured dot used as an option icon for statuses. */
export function ToneDot({ tone }: { tone: string }) {
  return <i className={'sp-tone-dot sp-tone-' + tone} aria-hidden="true" />;
}
export function PriorityIcon({ priority }: { priority: string }) {
  const bars = { LOW: 1, NORMAL: 2, HIGH: 3, URGENT: 4 }[priority] ?? 2;
  return (
    <span className={'sp-priority-bars sp-priority-' + priority.toLowerCase()} aria-hidden="true">
      {[1, 2, 3, 4].map((n) => (
        <i key={n} data-on={n <= bars || undefined} />
      ))}
    </span>
  );
}

function normalized(text: string) {
  return text.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
}
/**
 * Searchable picker for team members (assignee, watchers). A popover with a filter field
 * instead of a long menu; arrow keys move, Enter picks.
 */
export function PersonPicker({
  label,
  people,
  value,
  onSelect,
  disabled,
  emptyOption,
  trigger,
  className,
}: {
  label: string;
  people: SupportPerson[];
  /** Selected person id; '' when nobody is selected. */
  value?: string;
  onSelect: (id: string) => void;
  disabled?: boolean;
  /** Label of an extra "nobody" entry at the top (e.g. "Nicht zugewiesen"). */
  emptyOption?: string;
  /** Custom trigger content; default shows the selected person like a select. */
  trigger?: ReactNode;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const options = useMemo(() => {
    const terms = normalized(query.trim().replace(/^@/, '')).split(/\s+/).filter(Boolean);
    const matches = people.filter((p) =>
      terms.every((term) => normalized(p.displayName + ' ' + p.username).includes(term)),
    );
    return [
      ...(emptyOption && !terms.length ? [{ id: '', label: emptyOption, person: null }] : []),
      ...matches.map((p) => ({ id: p.id, label: p.displayName, person: p })),
    ];
  }, [people, query, emptyOption]);
  useEffect(() => setActive(0), [query, open]);
  useEffect(() => {
    list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const selected = people.find((p) => p.id === value);
  const choose = (id: string) => {
    setOpen(false);
    setQuery('');
    if (id !== value) onSelect(id);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        className={trigger ? cx('sp-link-btn', className) : cx('field-select', className)}
        disabled={disabled}
        aria-label={label}
      >
        {trigger ?? (
          <>
            <span>
              {selected ? (
                <>
                  <Avatar name={selected.displayName} src={selected.avatarUrl} size={22} />
                  <span className="sp-option-person">{selected.displayName}</span>
                </>
              ) : (
                <>
                  <span className="sp-avatar-empty" />
                  <span className="sp-muted">{emptyOption ?? '–'}</span>
                </>
              )}
            </span>
            <span aria-hidden="true" className="select-chevron">
              <ChevronRight size={15} style={{ transform: 'rotate(90deg)' }} />
            </span>
          </>
        )}
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          className="sp-picker-panel"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          aria-label={label}
        >
          <label className="sp-picker-search">
            <Search size={15} />
            <input
              type="search"
              value={query}
              autoFocus
              autoComplete="off"
              placeholder={t('Name oder @Benutzername …')}
              aria-label={t('Teammitglied suchen')}
              role="combobox"
              aria-expanded="true"
              aria-controls="sp-picker-options"
              aria-activedescendant={options[active] ? 'sp-pick-' + active : undefined}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, options.length - 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (options[active]) choose(options[active].id);
                }
              }}
            />
          </label>
          <ul id="sp-picker-options" role="listbox" aria-label={label} ref={list}>
            {options.map((o, i) => (
              <li
                key={o.id || 'none'}
                id={'sp-pick-' + i}
                role="option"
                aria-selected={o.id === (value ?? '')}
                data-active={i === active || undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o.id)}
              >
                {o.person ? (
                  <Avatar name={o.person.displayName} src={o.person.avatarUrl} size={24} />
                ) : (
                  <span className="sp-avatar-empty" />
                )}
                <span className="sp-option-person">
                  {o.label}
                  {o.person && <small>@{o.person.username}</small>}
                </span>
                {o.id === (value ?? '') && <Check size={15} className="sp-picker-check" />}
              </li>
            ))}
            {!options.length && <li className="sp-picker-empty">{t('Niemand gefunden.')}</li>}
          </ul>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}

/** 404 content of the support site and the staff panel. */
export function NotFoundState({ staff = false }: { staff?: boolean }) {
  const t = useT();
  return (
    <div className="sp-empty">
      <strong>{staff ? t('Bereich nicht gefunden') : t('Seite nicht gefunden')}</strong>
      <p>
        {staff
          ? t('Der Link ist veraltet oder der Bereich existiert nicht.')
          : t('Der Link ist veraltet oder die Seite wurde verschoben.')}
      </p>
      <a className="sp-btn sp-btn-secondary" href={staff ? '/staff' : '/'}>
        {staff ? t('Zur Übersicht') : t('Zur Hilfe')}
      </a>
    </div>
  );
}
