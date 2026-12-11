'use client';

import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { Button, Dialog } from '@filmary/ui';
import {
  developerScopes,
  developerTokenInput,
  developerTokenLifetimes,
  developerTokenLimit,
  developerTokenPrefix,
  type DeveloperScope,
  type DeveloperTokenInput,
  type DeveloperTokenView,
} from '@filmary/contracts';
import { useI18n } from '../../i18n';
import { api } from '@filmary/ui/api';
import { useSession } from '../shell/providers';
import { ErrorState } from '../shared/feedback/states';
import { useToast } from '../shared/feedback/toast';
import { CopyField } from './developer-copy';
import { scopeHint, scopeLabel } from './developer-scopes';

function TokenForm({
  disabled,
  onSave,
  onCancel,
}: {
  disabled: boolean;
  onSave: (input: DeveloperTokenInput) => void;
  onCancel: () => void;
}) {
  const { t, tp } = useI18n();
  const nameId = useId();
  const [name, setName] = useState('');
  const [days, setDays] = useState<DeveloperTokenInput['days']>(30);
  const [scopes, setScopes] = useState<DeveloperScope[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const nameError = name.trim().length < 2 || name.trim().length > 60;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    const parsed = developerTokenInput.safeParse({
      name: name.trim(),
      days,
      scopes: developerScopes.filter((scope) => scopes.includes(scope)),
    });
    if (parsed.success) onSave(parsed.data);
  }

  return (
    <form className="developer-form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={nameId}>{t('dt.name')}</label>
        <input
          id={nameId}
          maxLength={60}
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={submitted && nameError ? true : undefined}
          placeholder={t('dt.namePlaceholder')}
        />
        <p className={submitted && nameError ? 'field-error' : 'field-hint'}>
          {submitted && nameError ? t('developer.nameInvalid') : t('dt.nameHint')}
        </p>
      </div>
      <fieldset className="developer-choice-group">
        <legend>{t('dt.lifetime')}</legend>
        <div className="developer-lifetimes">
          {developerTokenLifetimes.map((value) => (
            <label key={value} className="developer-choice is-compact">
              <input
                type="radio"
                name="days"
                checked={days === value}
                onChange={() => setDays(value)}
              />
              <span>
                <strong>{tp('dt.days', value)}</strong>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="developer-choice-group">
        <legend>{t('developer.scopes')}</legend>
        <div className="developer-scope-options">
          {developerScopes.map((scope) => (
            <label key={scope} className="developer-choice is-check">
              <input
                type="checkbox"
                checked={scopes.includes(scope)}
                onChange={(event) =>
                  setScopes((current) =>
                    event.target.checked
                      ? [...current, scope]
                      : current.filter((value) => value !== scope),
                  )
                }
              />
              <span>
                <strong>
                  {t(scopeLabel[scope])} <code>{scope}</code>
                </strong>
                <small>{t(scopeHint[scope])}</small>
              </span>
            </label>
          ))}
        </div>
        {submitted && scopes.length === 0 && (
          <p className="field-error">{t('developer.scopesMissing')}</p>
        )}
      </fieldset>
      <p className="developer-warning">{t('dt.privateNote')}</p>
      <div className="developer-form-actions">
        <Button variant="secondary" disabled={disabled} onClick={onCancel}>
          {t('developer.cancel')}
        </Button>
        <Button type="submit" disabled={disabled}>
          {t('dt.create')}
        </Button>
      </div>
    </form>
  );
}

/** Personal access tokens: own scripts read the own data, nothing else. */
export function DeveloperTokens() {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<DeveloperTokenView | null>(null);
  const queryKey = ['developer', session.user?.id, 'tokens'];
  const tokens = useQuery({
    queryKey,
    queryFn: () => api<DeveloperTokenView[]>('/developer/tokens'),
  });
  const active = tokens.data?.filter((token) => new Date(token.expiresAt) > new Date()) ?? [];
  const atLimit = active.length >= developerTokenLimit;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
      await client.invalidateQueries({ queryKey });
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel developer-panel" aria-labelledby="developer-tokens">
      <header className="developer-head">
        <div>
          <h2 id="developer-tokens">{t('dt.title')}</h2>
          <p>{t('dt.intro')}</p>
        </div>
        <div className="developer-head-actions">
          <Button
            variant="secondary"
            onClick={() => setCreating(true)}
            disabled={!tokens.data || atLimit}
          >
            <Plus size={16} aria-hidden="true" /> {t('dt.new')}
          </Button>
        </div>
      </header>
      {tokens.error ? (
        <ErrorState error={tokens.error} onRetry={() => void tokens.refetch()} />
      ) : !tokens.data ? (
        <div role="status" className="skeleton skeleton-block" aria-label={t('common.loading')} />
      ) : active.length === 0 ? (
        <p className="developer-muted">{t('dt.empty')}</p>
      ) : (
        <ul className="developer-grants developer-tokens">
          {active.map((token) => (
            <li key={token.id}>
              <div className="developer-grant-main">
                <div className="developer-grant-title">
                  <KeyRound size={15} aria-hidden="true" />
                  <strong>{token.name}</strong>
                  <code className="developer-token-hint">{developerTokenPrefix + token.hint}…</code>
                </div>
                <p className="developer-meta">
                  {t('developer.created', { date: f.date(token.createdAt) ?? '' })}
                  {' · '}
                  {t('developer.expires', { date: f.date(token.expiresAt) ?? '' })}
                  {' · '}
                  {token.lastUsedAt
                    ? t('developer.lastActive', { time: f.relative(token.lastUsedAt) })
                    : t('developer.neverActive')}
                </p>
                <ul className="developer-tags">
                  {token.scopes.map((scope) => (
                    <li key={scope}>
                      {t(scopeLabel[scope])} <code>{scope}</code>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setRevoking(token)}
              >
                <Trash2 size={14} aria-hidden="true" /> {t('dt.revoke')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {tokens.data && (
        <p className="developer-foot">
          {atLimit
            ? t('dt.limit', { total: developerTokenLimit })
            : t('dt.count', { used: active.length, total: developerTokenLimit })}
        </p>
      )}

      <Dialog
        open={creating}
        onOpenChange={(open) => {
          if (!busy) setCreating(open);
        }}
        title={t('dt.new')}
        description={t('dt.intro')}
        closeLabel={t('developer.close')}
      >
        {creating && (
          <TokenForm
            disabled={busy}
            onCancel={() => setCreating(false)}
            onSave={(input) =>
              void run(async () => {
                const result = await api<{ token: DeveloperTokenView; secret: string }>(
                  '/developer/tokens',
                  { method: 'POST', body: JSON.stringify(input) },
                  session.csrfToken,
                );
                setCreating(false);
                setSecret(result.secret);
              })
            }
          />
        )}
      </Dialog>
      <Dialog
        open={secret !== null}
        onOpenChange={(open) => {
          if (!open) setSecret(null);
        }}
        title={t('dt.created')}
        closeLabel={t('developer.close')}
      >
        {secret && (
          <div className="developer-form">
            <p>{t('dt.createdHint')}</p>
            <CopyField label={t('dt.token')} value={secret} />
            <div className="developer-form-actions">
              <Button onClick={() => setSecret(null)}>{t('developer.close')}</Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setRevoking(null);
        }}
        size="sm"
        title={t('dt.revoke')}
        closeLabel={t('developer.close')}
      >
        {revoking && (
          <>
            <p>{t('dt.revokeConfirm', { name: revoking.name })}</p>
            <div className="developer-form-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setRevoking(null)}>
                {t('developer.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api(
                      '/developer/tokens/' + revoking.id,
                      { method: 'DELETE' },
                      session.csrfToken,
                    );
                    setRevoking(null);
                  })
                }
              >
                {t('dt.revoke')}
              </Button>
            </div>
          </>
        )}
      </Dialog>
    </section>
  );
}
