'use client';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Fingerprint,
  KeyRound,
  LifeBuoy,
  Loader2,
  Mail,
  Pencil,
  ShieldCheck,
  Smartphone,
  Usb,
  type LucideIcon,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import {
  securityActions,
  type AccountSecurity,
  type LoginProviderStatus,
  type SecurityAction,
  type SecurityCredential,
} from '@taleshelf/contracts';
import { useI18n, type MessageKey } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { ErrorState } from '../shared/feedback/states';
import { useAppShell } from '../../lib/native/shell-context';
import { startAppAuth } from '../../lib/native/bridge';

/** Every change is a page navigation into Keycloak's own action, rendered in the Taleshelf theme. */
const stepHref = (step: SecurityAction, credential?: string) =>
  '/api/auth/security/' +
  step +
  (credential ? '?credential=' + encodeURIComponent(credential) : '');

/**
 * Sign-in security: e-mail, password, passkeys and the second factor. Taleshelf shows the state;
 * Keycloak carries out each change (and asks for the password again where needed).
 */
export function SecuritySections() {
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['account-security', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<AccountSecurity>('/auth/security'),
    staleTime: 30_000,
  });
  useActionResult();
  if (query.error)
    return (
      <section className="panel settings-section">
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </section>
    );
  if (!query.data)
    return (
      <section className="panel settings-section">
        <div className="skeleton skeleton-block" />
      </section>
    );
  return (
    <>
      <LoginSection data={query.data} />
      <LoginProviders methods={query.data.loginProviders ?? []} />
      <TwoFactorSection data={query.data} />
    </>
  );
}

/** Shows the outcome of a step once after Keycloak sent the person back, then cleans the URL. */
function useActionResult() {
  const { t } = useI18n();
  const toast = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const shown = useRef(false);
  const step = params.get('security');
  const result = params.get('result');
  useEffect(() => {
    if (shown.current || !step || !result) return;
    shown.current = true;
    if (result === 'success' && (securityActions as readonly string[]).includes(step))
      toast(t(('security.done.' + step) as MessageKey));
    else if (result === 'cancelled') toast(t('security.cancelled'));
    else toast(t('security.failed'), 'error');
    router.replace(path + '?section=account', { scroll: false });
  }, [step, result, path, router, t, toast]);
}

function LoginSection({ data }: { data: AccountSecurity }) {
  const { t, f } = useI18n();
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="security-login-title">
      <div className="settings-intro">
        <h2 id="security-login-title">{t('settings.login')}</h2>
        <p>{t('security.loginText')}</p>
      </div>
      <ul className="session-list security-list">
        <MethodRow
          icon={Mail}
          title={t('security.email')}
          badge={
            data.email ? (
              <span className={'security-badge' + (data.emailVerified ? ' is-on' : ' is-warn')}>
                {t(data.emailVerified ? 'security.emailVerified' : 'security.emailUnverified')}
              </span>
            ) : null
          }
          detail={data.email ?? t('security.emailMissing')}
          action={<StepButton step="email" label={t('security.change')} />}
        />
        <MethodRow
          icon={KeyRound}
          title={t('security.password')}
          detail={
            !data.password
              ? t('security.passwordMissing')
              : data.password.createdAt
                ? t('security.passwordChanged', { date: f.date(data.password.createdAt) ?? '' })
                : t('security.passwordSet')
          }
          action={
            <StepButton
              step="password"
              label={t(data.password ? 'security.change' : 'security.setPassword')}
            />
          }
        />
      </ul>
      <div className="security-group">
        <div className="security-group-head">
          <span className="session-icon" aria-hidden="true">
            <Fingerprint size={18} />
          </span>
          <div className="session-main">
            <strong>{t('security.passkeys')}</strong>
            <span>{t('security.passkeysText')}</span>
          </div>
          {data.available.passkeys ? (
            <StepButton step="passkey" label={t('security.passkeyAdd')} />
          ) : (
            <span className="security-muted">{t('security.unavailable')}</span>
          )}
        </div>
        <CredentialList items={data.passkeys} fallback={t('security.passkeyName')} />
      </div>
    </section>
  );
}

const providerNames = { google: 'Google', hardcover: 'Hardcover', trakt: 'Trakt' };
/** The services' own marks, unmodified. */
const providerLogos = {
  google: '/brand/google.svg',
  hardcover: '/brand/hardcover.svg',
  trakt: '/brand/trakt-mark.svg',
};

function LoginProviders({ methods }: { methods: LoginProviderStatus[] }) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const shell = useAppShell();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<LoginProviderStatus | null>(null);
  async function connect(method: LoginProviderStatus) {
    if (busy) return;
    setBusy(true);
    try {
      const { next } = await api<{ next: string }>(
        '/auth/security/providers/' + method.provider,
        { method: 'POST' },
        session.csrfToken,
      );
      if (shell) await startAppAuth(next, shell);
      else window.location.assign(next);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!removing || busy) return;
    setBusy(true);
    try {
      await api(
        '/auth/security/providers/' + removing.provider,
        { method: 'DELETE' },
        session.csrfToken,
      );
      await client.invalidateQueries({ queryKey: ['account-security'] });
      toast(t('security.done.remove'));
      setRemoving(null);
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="panel settings-section is-stacked"
      aria-labelledby="security-providers-title"
    >
      <div className="settings-intro">
        <h2 id="security-providers-title">{t('security.providers')}</h2>
        <p>
          {t('security.providersText')}{' '}
          <a href="/settings?section=connections">{t('settings.connections')}</a>
        </p>
      </div>
      <ul className="session-list security-list">
        {methods.map((method) => (
          <MethodRow
            key={method.provider}
            logo={providerLogos[method.provider]}
            title={providerNames[method.provider]}
            badge={
              method.connected ? (
                <span className="security-badge is-on">{t('security.providerLinked')}</span>
              ) : null
            }
            detail={
              method.connected
                ? (method.username ?? t('security.providerLinked'))
                : t(method.available ? 'security.providerUnlinked' : 'security.unavailable')
            }
            action={
              method.connected ? (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busy || !method.removable}
                  onClick={() => setRemoving(method)}
                  title={!method.removable ? t('security.providerLast') : undefined}
                >
                  {t('security.remove')}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || !method.available}
                  onClick={() => void connect(method)}
                >
                  {t('security.providerLink')}
                </Button>
              )
            }
          />
        ))}
      </ul>
      {methods.some((method) => method.connected && !method.removable) && (
        <p className="field-hint">{t('security.providerLast')}</p>
      )}
      {removing && (
        <Dialog
          open
          title={t('security.providerRemoveTitle', { name: providerNames[removing.provider] })}
          onOpenChange={(open) => !open && !busy && setRemoving(null)}
          size="sm"
          dismissible={!busy}
          closeLabel={t('common.cancel')}
        >
          <p>{t('security.providerRemoveText')}</p>
          <div className="button-row end">
            <Button variant="ghost" disabled={busy} onClick={() => setRemoving(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void remove()}>
              {t('security.remove')}
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function TwoFactorSection({ data }: { data: AccountSecurity }) {
  const { t, f } = useI18n();
  const codes = data.recoveryCodes;
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="security-2fa-title">
      <div className="settings-intro">
        <h2 id="security-2fa-title" className="security-title">
          {t('security.twoFactor')}
          <span className={'security-badge' + (data.twoFactor ? ' is-on' : '')}>
            {data.twoFactor && <ShieldCheck size={12} aria-hidden="true" />}
            {t(data.twoFactor ? 'security.twoFactorOn' : 'security.twoFactorOff')}
          </span>
        </h2>
        <p>{t('security.twoFactorText')}</p>
      </div>
      <div className="security-group">
        <div className="security-group-head">
          <span className="session-icon" aria-hidden="true">
            <Smartphone size={18} />
          </span>
          <div className="session-main">
            <strong>{t('security.totp')}</strong>
            <span>{t('security.totpText')}</span>
          </div>
          <AddButton available={data.available.totp} step="totp" any={data.totp.length > 0} />
        </div>
        <CredentialList items={data.totp} fallback={t('security.totp')} />
      </div>
      <div className="security-group">
        <div className="security-group-head">
          <span className="session-icon" aria-hidden="true">
            <Usb size={18} />
          </span>
          <div className="session-main">
            <strong>{t('security.securityKey')}</strong>
            <span>{t('security.securityKeyText')}</span>
          </div>
          <AddButton
            available={data.available.securityKeys}
            step="security-key"
            any={data.securityKeys.length > 0}
          />
        </div>
        <CredentialList items={data.securityKeys} fallback={t('security.securityKey')} />
      </div>
      <div className="security-group">
        <div className="security-group-head">
          <span className="session-icon" aria-hidden="true">
            <LifeBuoy size={18} />
          </span>
          <div className="session-main">
            <strong>
              {t('security.recovery')}
              {codes && codes.remaining !== null && codes.total !== null && (
                <span className={'security-badge' + (codes.remaining > 2 ? ' is-on' : ' is-warn')}>
                  {t('security.recoveryLeft', { remaining: codes.remaining, total: codes.total })}
                </span>
              )}
            </strong>
            <span>
              {codes?.createdAt
                ? t('security.recoveryCreated', { date: f.date(codes.createdAt) ?? '' })
                : t('security.recoveryText')}
            </span>
          </div>
          {!data.available.recoveryCodes ? (
            <span className="security-muted">{t('security.unavailable')}</span>
          ) : codes ? (
            <div className="security-actions">
              <StepButton step="recovery-codes" label={t('security.recoveryRenew')} />
              <RemoveButton credential={codes.id} />
            </div>
          ) : (
            <StepButton step="recovery-codes" label={t('security.create')} />
          )}
        </div>
      </div>
      {data.twoFactor && !codes && data.available.recoveryCodes && (
        <p className="field-hint">{t('security.recommend')}</p>
      )}
    </section>
  );
}

function MethodRow({
  icon: Icon,
  logo,
  title,
  badge,
  detail,
  action,
}: {
  icon?: LucideIcon;
  logo?: string;
  title: string;
  badge?: ReactNode;
  detail: string;
  action: ReactNode;
}) {
  return (
    <li>
      <span className="session-icon" aria-hidden="true">
        {logo ? <img src={logo} alt="" width={20} height={20} /> : Icon && <Icon size={18} />}
      </span>
      <div className="session-main">
        <strong>
          {title}
          {badge}
        </strong>
        <span className="security-detail">{detail}</span>
      </div>
      {action}
    </li>
  );
}

/** Stored passkeys, keys or apps with their names; each can be renamed or removed. */
function CredentialList({ items, fallback }: { items: SecurityCredential[]; fallback: string }) {
  const { t, f } = useI18n();
  const [renaming, setRenaming] = useState<SecurityCredential | null>(null);
  if (!items.length) return null;
  return (
    <>
      <ul className="security-credentials">
        {items.map((item) => (
          <li key={item.id}>
            <div className="session-main">
              <strong>{item.label ?? fallback}</strong>
              {item.createdAt && (
                <span>{t('security.added', { date: f.date(item.createdAt) ?? '' })}</span>
              )}
            </div>
            <div className="security-actions">
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('security.renameNamed', { name: item.label ?? fallback })}
                onClick={() => setRenaming(item)}
              >
                <Pencil size={14} aria-hidden="true" />
                {t('security.rename')}
              </Button>
              <RemoveButton credential={item.id} />
            </div>
          </li>
        ))}
      </ul>
      {renaming && (
        <RenameDialog credential={renaming} fallback={fallback} onClose={() => setRenaming(null)} />
      )}
    </>
  );
}

/** Name change in place: no detour through the sign-in pages, Keycloak keeps the label. */
function RenameDialog({
  credential,
  fallback,
  onClose,
}: {
  credential: SecurityCredential;
  fallback: string;
  onClose: () => void;
}) {
  const { t, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [label, setLabel] = useState(credential.label ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const trimmed = label.trim();
  const unchanged = trimmed === (credential.label ?? '');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!trimmed || unchanged || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await api(
        '/auth/security/credentials/' + encodeURIComponent(credential.id) + '/label',
        { method: 'PUT', body: JSON.stringify({ label: trimmed }) },
        session.csrfToken,
      );
      await client.invalidateQueries({ queryKey: ['account-security'] });
      toast(t('security.renamed'));
      onClose();
    } catch (failure) {
      setProblem(error(failure));
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t('security.renameTitle', { name: credential.label ?? fallback })}
      size="sm"
      dismissible={!busy}
      closeLabel={t('common.cancel')}
    >
      <form className="security-rename" onSubmit={(event) => void save(event)}>
        <label className="field">
          <span className="field-label">{t('security.renameLabel')}</span>
          <input
            type="text"
            value={label}
            maxLength={60}
            autoComplete="off"
            autoFocus
            aria-invalid={!!problem}
            aria-describedby={problem ? 'security-rename-error' : undefined}
            onChange={(event) => {
              setLabel(event.target.value);
              setProblem(null);
            }}
          />
        </label>
        {problem && (
          <p id="security-rename-error" className="field-error" role="alert">
            {problem}
          </p>
        )}
        <div className="button-row end">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy || !trimmed || unchanged}>
            {busy && <Loader2 size={15} className="spin" />}
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function AddButton({
  available,
  step,
  any,
}: {
  available: boolean;
  step: SecurityAction;
  any: boolean;
}) {
  const { t } = useI18n();
  if (!available) return <span className="security-muted">{t('security.unavailable')}</span>;
  return <StepButton step={step} label={t(any ? 'security.add' : 'security.setUp')} />;
}

function StepButton({ step, label }: { step: SecurityAction; label: string }) {
  return (
    <Button asChild variant="secondary" size="sm">
      <a href={stepHref(step)}>{label}</a>
    </Button>
  );
}

function RemoveButton({ credential }: { credential: string }) {
  const { t } = useI18n();
  return (
    <Button asChild variant="danger" size="sm">
      <a href={stepHref('remove', credential)}>{t('security.remove')}</a>
    </Button>
  );
}
