'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, Loader2, LogOut, MonitorSmartphone, ShieldAlert, Trash2 } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import type { AccountDeletionResult, AccountSession } from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';

/** Signed-in devices with "sign out" for the others. */
export function SessionsSection() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['account-sessions', session.user?.id],
    enabled: !!session.user,
    queryFn: () => api<{ items: AccountSession[] }>('/me/sessions'),
  });
  async function end(id: string | null) {
    setBusy(id ?? 'all');
    try {
      const result = await api<{ ended: number }>(
        '/me/sessions' + (id ? '/' + id : ''),
        { method: 'DELETE' },
        session.csrfToken,
      );
      toast(id ? t('account.sessionEnded') : t('account.sessionsEnded', { count: result.ended }));
      await client.invalidateQueries({ queryKey: ['account-sessions'] });
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(null);
    }
  }
  const others = query.data?.items.filter((item) => !item.current).length ?? 0;
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="sessions-title">
      <div className="settings-intro">
        <h2 id="sessions-title">{t('account.sessionsTitle')}</h2>
        <p>{t('account.sessionsText')}</p>
      </div>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : (
        <>
          <ul className="session-list">
            {query.data.items.map((item) => (
              <li key={item.id} className={item.current ? 'is-current' : undefined}>
                <span className="session-icon" aria-hidden="true">
                  {/(iOS|Android)/.test(item.device) ? (
                    <MonitorSmartphone size={18} />
                  ) : (
                    <Laptop size={18} />
                  )}
                </span>
                <div className="session-main">
                  <strong>
                    {item.device || t('account.unknownDevice')}
                    {item.current && (
                      <span className="session-badge">{t('account.thisDevice')}</span>
                    )}
                  </strong>
                  <span>
                    {[
                      item.lastActiveAt
                        ? t('account.lastActive', { date: f.relative(item.lastActiveAt) })
                        : null,
                      item.createdAt
                        ? t('account.signedIn', { date: f.date(item.createdAt) ?? '' })
                        : null,
                      item.persistent ? t('account.remembered') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                {!item.current && (
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy !== null}
                    onClick={() => void end(item.id)}
                  >
                    {busy === item.id ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <LogOut size={14} />
                    )}
                    {t('account.endSession')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="settings-actions">
            <Button
              variant="danger"
              disabled={busy !== null || others === 0}
              onClick={() => void end(null)}
            >
              {busy === 'all' ? <Loader2 size={15} className="spin" /> : <LogOut size={15} />}
              {t('account.endOthers')}
            </Button>
            <p className="field-hint">{t('account.sessionsNote')}</p>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Deletes the account in two steps: Taleshelf data immediately (after typing the handle), then
 * the sign-in identity through Keycloak's own confirmation page.
 */
export function DeleteAccountSection() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [running, setRunning] = useState(false);
  const username = session.user?.username ?? '';
  const matches = typed.trim().replace(/^@/, '').toLowerCase() === username;
  async function run() {
    setRunning(true);
    try {
      const result = await api<AccountDeletionResult>(
        '/me/account/delete',
        { method: 'POST', body: JSON.stringify({ confirm: typed }) },
        session.csrfToken,
      );
      // Full navigation: the Taleshelf session is gone, Keycloak asks for its own confirmation.
      window.location.assign(result.next);
    } catch (failure) {
      toast(error(failure), 'error');
      setRunning(false);
    }
  }
  return (
    <section
      className="panel settings-section is-row data-danger"
      aria-labelledby="delete-account-title"
    >
      <div className="settings-intro">
        <h2 id="delete-account-title">{t('account.deleteTitle')}</h2>
        <p>{t('account.deleteText')}</p>
      </div>
      <div className="settings-actions">
        <Button variant="danger" onClick={() => setOpen(true)}>
          <Trash2 size={15} /> {t('account.deleteButton')}
        </Button>
        <Link href="/settings?section=data" className="text-button small">
          {t('account.exportFirst')}
        </Link>
      </div>
      <Dialog
        open={open}
        onOpenChange={(value) => !running && setOpen(value)}
        title={t('account.deleteConfirmTitle')}
        description={t('account.deleteConfirmText')}
        size="sm"
        dismissible={!running}
      >
        <form
          className="danger-confirm"
          onSubmit={(event) => {
            event.preventDefault();
            if (matches) void run();
          }}
        >
          <ul className="delete-steps">
            <li>
              <ShieldAlert size={15} aria-hidden="true" /> {t('account.deleteStep1')}
            </li>
            <li>
              <ShieldAlert size={15} aria-hidden="true" /> {t('account.deleteStep2')}
            </li>
          </ul>
          <label className="field">
            <span className="field-label">{t('account.deleteType', { name: username })}</span>
            <input
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </label>
          <div className="button-row end">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={running}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="danger" disabled={running || !matches}>
              {running ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
              {t('account.deleteFinal')}
            </Button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
