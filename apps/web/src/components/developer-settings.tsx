'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Check, ChevronDown, Copy, Plus, Trash2, UserPlus } from 'lucide-react';
import { Button, Dialog } from '@filmary/ui';
import {
  developerClientInput,
  developerClientLimit,
  developerRedirectLimit,
  developerRedirectProblem,
  developerScopes,
  developerTesterLimit,
  type DeveloperClientInput,
  type DeveloperClientView,
  type DeveloperGrantView,
  type DeveloperRedirectProblem,
  type DeveloperScope,
} from '@filmary/contracts';
import { useI18n, type MessageKey } from '../i18n';
import { api } from '../lib/api';
import { useSession } from './providers';
import { ErrorState } from './states';
import { useToast } from './toast';
import { scopeHint, scopeLabel } from './developer-scopes';
import '../app/styles/developer.css';

const testerSlots = developerTesterLimit - 1;
type Environment = DeveloperClientInput['environment'];
type ClientType = DeveloperClientInput['type'];
type Receipt = { label: MessageKey; hint: MessageKey; value: string };
type Created = { client: DeveloperClientView; secret: string | null };
type Confirmation = {
  title: MessageKey;
  detail: MessageKey;
  run: () => Promise<unknown>;
};

function CopyField({ label, value, hint }: { label: string; value: string; hint?: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const field = useId();
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast(t('developer.copied'));
    } catch {
      // The selected field can still be copied with the browser's native controls.
      input.current?.select();
    }
  }
  return (
    <div className="field developer-copy-field">
      <label htmlFor={field}>{label}</label>
      <span className="developer-copy">
        <input
          id={field}
          ref={input}
          dir="ltr"
          readOnly
          value={value}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          size="icon"
          aria-label={t('developer.copy') + ' · ' + label}
          variant="secondary"
          onClick={() => void copy()}
        >
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        </Button>
      </span>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
}

function Badge({ children, tone }: { children: ReactNode; tone?: 'prod' | 'dev' }) {
  return <span className={'developer-badge' + (tone ? ' is-' + tone : '')}>{children}</span>;
}

function Choice<T extends string>({
  name,
  value,
  checked,
  onChange,
  title,
  code,
  hint,
}: {
  name: string;
  value: T;
  checked: boolean;
  onChange: (value: T) => void;
  title: string;
  code?: string;
  hint: string;
}) {
  return (
    <label className="developer-choice">
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
      />
      <span>
        <strong>
          {title} {code && <code>{code}</code>}
        </strong>
        <small>{hint}</small>
      </span>
    </label>
  );
}

const problemKey = (problem: DeveloperRedirectProblem, environment: Environment): MessageKey =>
  problem === 'reserved'
    ? 'developer.problemReserved'
    : problem === 'https'
      ? environment === 'DEV'
        ? 'developer.problemHttpsDev'
        : 'developer.problemHttpsProd'
      : 'developer.problemFormat';

function AppForm({
  app,
  disabled,
  onSave,
  onCancel,
}: {
  app?: DeveloperClientView;
  disabled: boolean;
  onSave: (input: DeveloperClientInput) => void;
  onCancel?: () => void;
}) {
  const { t, tp } = useI18n();
  const ids = { name: useId(), callbacks: useId(), callbacksHint: useId(), errors: useId() };
  const [name, setName] = useState(app?.name ?? '');
  const [environment, setEnvironment] = useState<Environment>(app?.environment ?? 'DEV');
  const [type, setType] = useState<ClientType>(app?.type ?? 'PUBLIC');
  const [callbacks, setCallbacks] = useState(app?.redirectUris.join('\n') ?? '');
  const [scopes, setScopes] = useState<DeveloperScope[]>(app?.scopes ?? []);
  const [submitted, setSubmitted] = useState(false);
  const [invalid, setInvalid] = useState(false);

  const lines = callbacks.split(/\r?\n/).map((value) => value.trim());
  const uris = lines.filter(Boolean);
  const lineProblems = lines
    .map((value, index) => ({ line: index + 1, value }))
    .filter(({ value }) => value)
    .map(({ line, value }) => ({ line, problem: developerRedirectProblem(value, environment) }))
    .filter((entry): entry is { line: number; problem: DeveloperRedirectProblem } =>
      Boolean(entry.problem),
    );
  const trimmedName = name.trim();
  const nameError =
    trimmedName.length < 2 || trimmedName.length > 60 ? t('developer.nameInvalid') : null;
  const callbackError =
    uris.length === 0
      ? t('developer.callbacksMissing')
      : uris.length > developerRedirectLimit
        ? t('developer.callbacksTooMany', { total: developerRedirectLimit })
        : new Set(uris).size !== uris.length
          ? t('developer.callbacksDuplicate')
          : null;
  const scopeError = scopes.length === 0 ? t('developer.scopesMissing') : null;
  const changesGrants =
    !!app &&
    (app.redirectUris.join('\n') !== uris.join('\n') ||
      app.scopes.length !== scopes.length ||
      app.scopes.some((scope) => !scopes.includes(scope)));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    const parsed = developerClientInput.safeParse({
      name: trimmedName,
      environment,
      type,
      redirectUris: uris,
      scopes: developerScopes.filter((scope) => scopes.includes(scope)),
    });
    // Field messages explain most problems; the summary covers anything only the schema catches.
    setInvalid(
      !parsed.success && !nameError && !callbackError && !scopeError && !lineProblems.length,
    );
    if (parsed.success) onSave(parsed.data);
  }

  const showNameError = submitted && nameError;
  const showCallbackError = (submitted || uris.length > developerRedirectLimit) && callbackError;

  return (
    <form className="developer-form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={ids.name}>{t('developer.name')}</label>
        <input
          id={ids.name}
          name="name"
          required
          maxLength={60}
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={showNameError ? true : undefined}
          aria-describedby={ids.name + '-hint'}
        />
        <p id={ids.name + '-hint'} className={showNameError ? 'field-error' : 'field-hint'}>
          {showNameError || t('developer.nameHint')}
        </p>
      </div>

      {app ? (
        <p className="developer-fixed">
          <Badge tone={app.environment === 'PROD' ? 'prod' : 'dev'}>{app.environment}</Badge>
          <Badge>
            {t(app.type === 'PUBLIC' ? 'developer.typePublic' : 'developer.typeConfidential')}
          </Badge>
          <span>{t('developer.fixedHint')}</span>
        </p>
      ) : (
        <>
          <fieldset className="developer-choice-group">
            <legend>{t('developer.environment')}</legend>
            <div className="developer-choices">
              <Choice
                name="environment"
                value="DEV"
                checked={environment === 'DEV'}
                onChange={setEnvironment}
                title={t('developer.envDev')}
                code="DEV"
                hint={t('developer.envDevHint', { count: testerSlots })}
              />
              <Choice
                name="environment"
                value="PROD"
                checked={environment === 'PROD'}
                onChange={setEnvironment}
                title={t('developer.envProd')}
                code="PROD"
                hint={t('developer.envProdHint')}
              />
            </div>
          </fieldset>
          <fieldset className="developer-choice-group">
            <legend>{t('developer.type')}</legend>
            <div className="developer-choices">
              <Choice
                name="type"
                value="PUBLIC"
                checked={type === 'PUBLIC'}
                onChange={setType}
                title={t('developer.typePublic')}
                hint={t('developer.typePublicHint')}
              />
              <Choice
                name="type"
                value="CONFIDENTIAL"
                checked={type === 'CONFIDENTIAL'}
                onChange={setType}
                title={t('developer.typeConfidential')}
                hint={t('developer.typeConfidentialHint')}
              />
            </div>
            <p className="field-hint">{t('developer.fixedHint')}</p>
          </fieldset>
        </>
      )}

      <div className="field">
        <div className="developer-label-row">
          <label htmlFor={ids.callbacks}>{t('developer.callbacks')}</label>
          <span
            className={
              'developer-counter' + (uris.length > developerRedirectLimit ? ' is-over' : '')
            }
          >
            {t('developer.callbackCount', { count: uris.length, total: developerRedirectLimit })}
          </span>
        </div>
        <textarea
          id={ids.callbacks}
          name="callbacks"
          rows={3}
          dir="ltr"
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          required
          maxLength={5004}
          value={callbacks}
          onChange={(event) => setCallbacks(event.target.value)}
          aria-invalid={lineProblems.length || showCallbackError ? true : undefined}
          aria-describedby={ids.callbacksHint + ' ' + ids.errors}
          placeholder={
            environment === 'DEV'
              ? 'http://localhost:3000/callback'
              : 'https://example.com/callback'
          }
        />
        <div id={ids.errors} aria-live="polite">
          {lineProblems.length > 0 && (
            <ul className="developer-problems">
              {lineProblems.map(({ line, problem }) => (
                <li key={line}>
                  {t('developer.callbackLine', {
                    line,
                    problem: t(problemKey(problem, environment)),
                  })}
                </li>
              ))}
            </ul>
          )}
          {showCallbackError && <p className="field-error">{showCallbackError}</p>}
        </div>
        <p id={ids.callbacksHint} className="field-hint">
          {t('developer.callbacksHint')}
        </p>
      </div>

      <fieldset className="developer-choice-group">
        <legend>{t('developer.scopes')}</legend>
        <div className="developer-scope-options">
          {developerScopes.map((scope) => (
            <label key={scope} className="developer-choice is-check">
              <input
                type="checkbox"
                name="scopes"
                value={scope}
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
        {submitted && scopeError && <p className="field-error">{scopeError}</p>}
      </fieldset>

      {invalid && (
        <p className="form-error" role="alert">
          {t('developer.invalid')}
        </p>
      )}
      {changesGrants && app.connections > 0 && (
        <p className="developer-warning" role="status">
          {tp('developer.reconsent', app.connections)}
        </p>
      )}
      <div className="developer-form-actions">
        {onCancel && (
          <Button variant="secondary" disabled={disabled} onClick={onCancel}>
            {t('developer.cancel')}
          </Button>
        )}
        <Button type="submit" disabled={disabled}>
          {t(app ? 'developer.save' : 'developer.create')}
        </Button>
      </div>
    </form>
  );
}

function authorizeExample(app: DeveloperClientView) {
  const url = new URL('/api/oauth/authorize', window.location.origin);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', app.id);
  url.searchParams.set('redirect_uri', app.redirectUris[0] ?? '');
  url.searchParams.set('scope', app.scopes.join(' '));
  url.searchParams.set('code_challenge_method', 'S256');
  // Placeholders stay readable instead of percent-encoded.
  return url.href + '&state=STATE&code_challenge=CHALLENGE';
}

export function DeveloperSettings() {
  const { t, tp, f, error } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const queryKey = ['developer', session.user?.id];
  const apps = useQuery({
    queryKey: [...queryKey, 'apps'],
    queryFn: () => api<DeveloperClientView[]>('/developer/apps'),
  });
  const connections = useQuery({
    queryKey: [...queryKey, 'connections'],
    queryFn: () => api<DeveloperGrantView[]>('/developer/connections'),
  });
  const atLimit = (apps.data?.length ?? 0) >= developerClientLimit;

  function write<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) {
    return api<T>(
      '/developer' + path,
      { method, body: body === undefined ? undefined : JSON.stringify(body) },
      session.csrfToken,
    );
  }

  async function mutate(work: () => Promise<unknown>) {
    if (busy) return false;
    setBusy(true);
    try {
      await work();
      setConfirmation(null);
      await client.invalidateQueries({ queryKey });
      return true;
    } catch (failure) {
      toast(error(failure), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: string, open: boolean) {
    setExpanded((current) => {
      if (current.has(id) === open) return current;
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function showSecret(value: string) {
    setReceipt({ label: 'developer.secret', hint: 'developer.secretHint', value });
  }

  return (
    <>
      <section className="panel developer-panel" aria-labelledby="developer-apps">
        <header className="developer-head">
          <div>
            <h2 id="developer-apps">{t('developer.apps')}</h2>
            <p>{t('developer.intro')}</p>
          </div>
          <div className="developer-head-actions">
            <Button variant="secondary" asChild>
              <Link href="/developers">
                {t('developer.docsShort')} <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            </Button>
            <Button onClick={() => setCreating(true)} disabled={atLimit || !apps.data}>
              <Plus size={16} aria-hidden="true" /> {t('developer.newApp')}
            </Button>
          </div>
        </header>

        {apps.error ? (
          <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />
        ) : !apps.data ? (
          <div role="status" className="skeleton skeleton-block" aria-label={t('common.loading')} />
        ) : apps.data.length === 0 ? (
          <div className="developer-empty">
            <h3>{t('developer.emptyTitle')}</h3>
            <ol className="developer-steps">
              {(['1', '2', '3'] as const).map((step) => (
                <li key={step}>
                  <strong>{t(('developer.step' + step) as MessageKey)}</strong>
                  <span>{t(('developer.step' + step + 'Text') as MessageKey)}</span>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <div className="developer-apps">
            {apps.data.map((app) => {
              const path = '/apps/' + app.id;
              const open = expanded.has(app.id);
              return (
                <details
                  className="developer-app"
                  key={app.id}
                  open={open}
                  onToggle={(event) => toggle(app.id, event.currentTarget.open)}
                >
                  <summary>
                    <span className="developer-app-title">
                      <strong>{app.name}</strong>
                      <span className="developer-meta">
                        {t('developer.created', { date: f.date(app.createdAt) ?? '' })} ·{' '}
                        {app.connections
                          ? tp('developer.members', app.connections)
                          : t('developer.noMembers')}
                      </span>
                    </span>
                    <span className="developer-badges">
                      <Badge tone={app.environment === 'PROD' ? 'prod' : 'dev'}>
                        {app.environment}
                      </Badge>
                      <Badge>
                        {t(
                          app.type === 'PUBLIC'
                            ? 'developer.typePublic'
                            : 'developer.typeConfidential',
                        )}
                      </Badge>
                    </span>
                    <ChevronDown className="developer-chevron" size={18} aria-hidden="true" />
                  </summary>
                  {open && (
                    <div className="developer-app-body">
                      <section className="developer-block">
                        <h3>{t('developer.credentials')}</h3>
                        <CopyField label={t('developer.clientId')} value={app.id} />
                        {app.type === 'CONFIDENTIAL' && (
                          <div className="developer-row">
                            <div>
                              <strong>{t('developer.secret')}</strong>
                              <p className="field-hint">{t('developer.secretStored')}</p>
                            </div>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                setConfirmation({
                                  title: 'developer.rotate',
                                  detail: 'developer.confirmRotate',
                                  run: async () =>
                                    showSecret(
                                      (await write<{ secret: string }>(path + '/secret', 'POST'))
                                        .secret,
                                    ),
                                })
                              }
                            >
                              {t('developer.rotate')}
                            </Button>
                          </div>
                        )}
                        <CopyField
                          label={t('developer.authorizeUrl')}
                          value={authorizeExample(app)}
                          hint={t('developer.authorizeHint')}
                        />
                      </section>

                      <section className="developer-block">
                        <div className="developer-block-head">
                          <h3>{t('developer.configuration')}</h3>
                          {editing !== app.id && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setEditing(app.id)}
                            >
                              {t('developer.edit')}
                            </Button>
                          )}
                        </div>
                        {editing === app.id ? (
                          <AppForm
                            app={app}
                            disabled={busy}
                            onCancel={() => setEditing(null)}
                            onSave={({ name, redirectUris, scopes }) =>
                              void mutate(async () => {
                                await write(path, 'PATCH', { name, redirectUris, scopes });
                                setEditing(null);
                                toast(t('developer.saved'));
                              })
                            }
                          />
                        ) : (
                          <dl className="developer-summary">
                            <div>
                              <dt>{t('developer.scopes')}</dt>
                              <dd>
                                <ul className="developer-tags">
                                  {app.scopes.map((scope) => (
                                    <li key={scope}>
                                      {t(scopeLabel[scope])} <code>{scope}</code>
                                    </li>
                                  ))}
                                </ul>
                              </dd>
                            </div>
                            <div>
                              <dt>{t('developer.callbacks')}</dt>
                              <dd>
                                <ul className="developer-uris">
                                  {app.redirectUris.map((uri) => (
                                    <li key={uri}>
                                      <code dir="ltr">{uri}</code>
                                    </li>
                                  ))}
                                </ul>
                              </dd>
                            </div>
                          </dl>
                        )}
                      </section>

                      {app.environment === 'DEV' && (
                        <section className="developer-block">
                          <div className="developer-block-head">
                            <h3>{t('developer.testers')}</h3>
                            <span className="developer-counter">
                              {t('developer.testerCount', {
                                used: app.testers.length,
                                total: testerSlots,
                              })}
                            </span>
                          </div>
                          <span className="progress" aria-hidden="true">
                            <span
                              style={{ width: (app.testers.length / testerSlots) * 100 + '%' }}
                            />
                          </span>
                          <p className="field-hint">{t('developer.testerOwner')}</p>
                          {app.testers.length > 0 && (
                            <ul className="developer-list">
                              {app.testers.map((tester) => (
                                <li key={tester.slot}>
                                  {tester.username ? (
                                    <Link href={'/u/' + tester.username}>@{tester.username}</Link>
                                  ) : (
                                    <span className="developer-pending">
                                      <Badge>{t('developer.pending')}</Badge>
                                      {t('developer.invitePending', {
                                        date: f.dateTime(tester.inviteExpiresAt) ?? '',
                                      })}
                                    </span>
                                  )}
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label={
                                      t('developer.removeTester') +
                                      ' · ' +
                                      (tester.username ? '@' + tester.username : tester.slot)
                                    }
                                    title={t('developer.removeTester')}
                                    disabled={busy}
                                    onClick={() =>
                                      setConfirmation({
                                        title: 'developer.removeTester',
                                        detail: 'developer.confirmRemove',
                                        run: () =>
                                          write(path + '/testers/' + tester.slot, 'DELETE'),
                                      })
                                    }
                                  >
                                    <Trash2 size={16} aria-hidden="true" />
                                  </Button>
                                </li>
                              ))}
                            </ul>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            className="developer-inline-action"
                            disabled={busy || app.testers.length >= testerSlots}
                            onClick={() =>
                              void mutate(async () => {
                                const invite = await write<{ token: string }>(
                                  path + '/testers',
                                  'POST',
                                );
                                const url = new URL('/oauth/tester', window.location.origin);
                                url.searchParams.set('invite', invite.token);
                                setReceipt({
                                  label: 'developer.inviteLink',
                                  hint: 'developer.inviteHint',
                                  value: url.href,
                                });
                              })
                            }
                          >
                            <UserPlus size={15} aria-hidden="true" /> {t('developer.invite')}
                          </Button>
                        </section>
                      )}

                      <section className="developer-block developer-danger">
                        <div>
                          <h3>{t('developer.delete')}</h3>
                          <p className="field-hint">{t('developer.dangerText')}</p>
                        </div>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            setConfirmation({
                              title: 'developer.delete',
                              detail: 'developer.confirmDelete',
                              run: () => write(path, 'DELETE'),
                            })
                          }
                        >
                          {t('developer.delete')}
                        </Button>
                      </section>
                    </div>
                  )}
                </details>
              );
            })}
          </div>
        )}
        {apps.data && apps.data.length > 0 && (
          <p className="developer-foot">
            {atLimit
              ? t('developer.limitReached', { total: developerClientLimit })
              : t('developer.appCount', {
                  used: apps.data.length,
                  total: developerClientLimit,
                })}
          </p>
        )}
      </section>

      <section className="panel developer-panel" aria-labelledby="developer-connections">
        <header className="developer-head">
          <div>
            <h2 id="developer-connections">{t('developer.connections')}</h2>
            <p>{t('developer.connectionsIntro')}</p>
          </div>
        </header>
        {connections.error ? (
          <ErrorState error={connections.error} onRetry={() => void connections.refetch()} />
        ) : !connections.data ? (
          <div role="status" className="skeleton skeleton-block" aria-label={t('common.loading')} />
        ) : connections.data.length === 0 ? (
          <p className="developer-muted">{t('developer.noConnections')}</p>
        ) : (
          <ul className="developer-grants">
            {connections.data.map((grant) => (
              <li key={grant.clientId}>
                <div className="developer-grant-main">
                  <div className="developer-grant-title">
                    <strong>{grant.name}</strong>
                    <Badge tone={grant.environment === 'PROD' ? 'prod' : 'dev'}>
                      {grant.environment}
                    </Badge>
                  </div>
                  <p className="developer-meta">
                    <Link href={'/u/' + grant.owner}>
                      {t('developer.by', { owner: '@' + grant.owner })}
                    </Link>
                    {' · '}
                    {t('developer.grantedAt', { date: f.date(grant.grantedAt) ?? '' })}
                    {' · '}
                    {grant.lastActiveAt
                      ? t('developer.lastActive', { time: f.relative(grant.lastActiveAt) })
                      : t('developer.neverActive')}
                    {' · '}
                    {t('developer.expires', { date: f.date(grant.expiresAt) ?? '' })}
                  </p>
                  <ul className="developer-tags">
                    {grant.scopes.map((scope) => (
                      <li key={scope}>{t(scopeLabel[scope])}</li>
                    ))}
                  </ul>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    setConfirmation({
                      title: 'developer.disconnect',
                      detail: 'developer.confirmDisconnect',
                      run: () => write('/connections/' + grant.clientId, 'DELETE'),
                    })
                  }
                >
                  {t('developer.disconnect')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog
        open={creating}
        onOpenChange={(open) => {
          if (!busy) setCreating(open);
        }}
        size="lg"
        title={t('developer.createTitle')}
        description={t('developer.intro')}
        closeLabel={t('developer.close')}
      >
        {creating && (
          <AppForm
            disabled={busy}
            onCancel={() => setCreating(false)}
            onSave={(input) =>
              void mutate(async () => {
                const result = await write<Created>('/apps', 'POST', input);
                setCreating(false);
                toggle(result.client.id, true);
                setCreated(result);
              })
            }
          />
        )}
      </Dialog>
      <Dialog
        open={created !== null}
        onOpenChange={(open) => {
          if (!open) setCreated(null);
        }}
        title={t('developer.createdTitle')}
        description={created?.client.name}
        closeLabel={t('developer.close')}
      >
        {created && (
          <div className="developer-form">
            <p>{t('developer.createdIntro')}</p>
            <CopyField label={t('developer.clientId')} value={created.client.id} />
            {created.secret && (
              <>
                <CopyField label={t('developer.secret')} value={created.secret} />
                <p className="developer-warning">{t('developer.secretHint')}</p>
              </>
            )}
            <div className="developer-form-actions">
              <Button variant="secondary" asChild>
                <Link href="/developers#quickstart">
                  {t('developer.quickstart')} <ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </Button>
              <Button onClick={() => setCreated(null)}>{t('developer.close')}</Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog
        open={confirmation !== null && receipt === null}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirmation(null);
        }}
        size="sm"
        title={confirmation ? t(confirmation.title) : t('developer.apps')}
        closeLabel={t('developer.close')}
      >
        {confirmation && (
          <>
            <p>{t(confirmation.detail)}</p>
            <div className="developer-form-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setConfirmation(null)}>
                {t('developer.cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => void mutate(confirmation.run)}
              >
                {t(confirmation.title)}
              </Button>
            </div>
          </>
        )}
      </Dialog>
      <Dialog
        open={receipt !== null}
        onOpenChange={(open) => {
          if (!open) setReceipt(null);
        }}
        title={receipt ? t(receipt.label) : t('developer.apps')}
        closeLabel={t('developer.close')}
      >
        {receipt && (
          <div className="developer-form">
            <p>{t(receipt.hint)}</p>
            <CopyField label={t(receipt.label)} value={receipt.value} />
            <div className="developer-form-actions">
              <Button onClick={() => setReceipt(null)}>{t('developer.close')}</Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
