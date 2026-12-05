'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, LoaderCircle, LogIn, TriangleAlert } from 'lucide-react';
import {
  ideaStatusLabels,
  staffRoleLabels,
  ticketPriorityLabels,
  ticketStatusLabels,
  type IdeaStatus,
  type TicketPriority,
  type TicketStatus,
} from '@filmary/contracts';
import { Select } from '@filmary/ui';
import { PortalLink, useAppAsset } from './links';
import { useOptionalSupport } from './session';

export function cx(...values: (string | false | null | undefined)[]) {
  return values.filter(Boolean).join(' ');
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <LoaderCircle className="sp-spin" size={size} aria-hidden="true" />;
}
export function Loading({ label = 'Wird geladen …', compact = false }) {
  return (
    <div className={cx('sp-loading', compact && 'is-compact')} role="status">
      <Spinner /> {label}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="sp-error-state" role="alert">
      <TriangleAlert size={18} />
      <div>
        <strong>Das hat nicht geklappt.</strong>
        <span>{error.message}</span>
      </div>
      {retry && (
        <button type="button" className="sp-btn sp-btn-ghost sp-btn-sm" onClick={retry}>
          Erneut versuchen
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
  return (
    <span className={'sp-badge sp-tone-' + toneOfTicket(status)}>
      <i aria-hidden="true" />
      {ticketStatusLabels[status as TicketStatus] ?? status}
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
  const bars = { LOW: 1, NORMAL: 2, HIGH: 3, URGENT: 4 }[priority] ?? 2;
  return (
    <span className={'sp-priority sp-priority-' + priority.toLowerCase()} title={'Priorität'}>
      <span className="sp-priority-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <i key={n} data-on={n <= bars || undefined} />
        ))}
      </span>
      {ticketPriorityLabels[priority as TicketPriority] ?? priority}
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
  return (
    <span className={'sp-badge sp-tone-' + toneOfIdea(status)}>
      <i aria-hidden="true" />
      {ideaStatusLabels[status]}
    </span>
  );
}
export function RoleBadge({ role }: { role: string }) {
  return (
    <span className={'sp-role sp-role-' + (role === 'OWNER' ? 'admin' : role.toLowerCase())}>
      {staffRoleLabels[role as keyof typeof staffRoleLabels] ?? role}
    </span>
  );
}

const relative = new Intl.RelativeTimeFormat('de-DE', { numeric: 'auto' });
export function formatRelative(date: string | Date) {
  const diff = (new Date(date).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return 'gerade eben';
  if (abs < 3600) return relative.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 7) return relative.format(Math.round(diff / 86400), 'day');
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' }).format(new Date(date));
}
export function Time({ date, relative: rel = false }: { date: string; relative?: boolean }) {
  const support = useOptionalSupport();
  const zone = support?.session.user?.timezone ?? 'Europe/Berlin';
  const full = new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  }).format(new Date(date));
  // Relative labels depend on "now"; render them after mount to avoid hydration drift.
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    if (rel) setNow(formatRelative(date));
  }, [date, rel]);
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
  if (page === 1 && !more) return null;
  return (
    <nav className="sp-pager" aria-label="Seitennavigation">
      <button
        type="button"
        className="sp-btn sp-btn-ghost sp-btn-sm"
        disabled={page === 1}
        onClick={() => change(page - 1)}
      >
        <ChevronLeft size={16} /> Zurück
      </button>
      <span>Seite {page}</span>
      <button
        type="button"
        className="sp-btn sp-btn-ghost sp-btn-sm"
        disabled={!more}
        onClick={() => change(page + 1)}
      >
        Weiter <ChevronRight size={16} />
      </button>
    </nav>
  );
}

/** Asks once more before destructive actions, without a modal. */
export function ConfirmButton({
  children,
  confirm = 'Wirklich?',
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
      {confirm}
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
  title = 'Melde dich mit deinem Filmary-Konto an',
  text = 'Support, Ideen und Abstimmungen nutzen dasselbe Konto wie Filmary. Du musst dich nicht neu registrieren.',
  returnTo,
}: {
  title?: string;
  text?: string;
  returnTo: string;
}) {
  return (
    <div className="sp-login-card">
      <span className="sp-empty-icon">
        <LogIn size={22} />
      </span>
      <strong>{title}</strong>
      <p>{text}</p>
      <a className="sp-btn sp-btn-primary" href={loginHref(returnTo)}>
        Mit Filmary anmelden
      </a>
    </div>
  );
}

const EMPTY = '__empty__';
/**
 * Styled dropdown (Radix menu from @filmary/ui) instead of the native select, so options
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
