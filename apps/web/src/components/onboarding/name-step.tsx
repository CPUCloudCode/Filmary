'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  privacySections,
  profileInput,
  type HandleCheck,
  type OnboardingStart,
  type PrivacySettings,
  type Profile,
} from '@taleshelf/contracts';
import { Button } from '@taleshelf/ui';
import { api, ApiError } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { useActions } from '../../lib/hooks';
import { visibilityOptions } from '../account/appearance-fields';
import { useDebounced } from '../catalog/search/search-palette';
import { Avatar } from '../shared/media/media';
import { useSession } from '../shell/providers';
import { NextLabel, StepActions, type StepProps } from './step-parts';

const fallbackNames = ['Filmfreund'];

export function NameStep({ user, onNext, onBack }: StepProps) {
  const { t, error: describe } = useI18n();
  const { session } = useSession();
  const client = useQueryClient();
  const actions = useActions();
  const start = useQuery({
    queryKey: ['onboarding', user.id],
    staleTime: Infinity,
    queryFn: () => api<OnboardingStart>('/me/onboarding'),
  });
  const generated = start.data?.generatedHandle === true;
  const suggestions = start.data?.suggestions ?? [];
  // `null` = untouched: a made-up handle is replaced by the best free suggestion.
  const [typed, setTyped] = useState<string | null>(null);
  const username = typed ?? (generated ? (suggestions[0] ?? '') : user.username);
  const [displayName, setDisplayName] = useState(
    fallbackNames.includes(user.displayName) ? '' : user.displayName,
  );
  const [visibility, setVisibility] = useState<Profile['visibility']>(user.visibility);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [tried, setTried] = useState(false);

  const wanted = useDebounced(username, 300);
  const valid = profileInput.shape.username.safeParse(username).success;
  const check = useQuery({
    queryKey: ['handle-check', user.id, wanted],
    enabled: valid && wanted === username && username !== user.username,
    staleTime: 10_000,
    queryFn: () => api<HandleCheck>('/me/username-check?' + new URLSearchParams({ value: wanted })),
  });
  const state = !username
    ? null
    : !valid
      ? 'INVALID'
      : username === user.username
        ? 'OWN'
        : (wanted === username && check.data?.state) || null;
  const nameOk = profileInput.shape.displayName.safeParse(displayName).success;
  const blocked = state === 'TAKEN' || state === 'RESERVED' || state === 'INVALID';
  useEffect(() => setFailure(''), [username, displayName, visibility]);

  async function save() {
    setTried(true);
    if (!nameOk || !username || blocked) return;
    const name = displayName.trim();
    setBusy(true);
    setFailure('');
    try {
      if (
        username !== user.username ||
        name !== user.displayName ||
        visibility !== user.visibility
      ) {
        await api(
          '/me',
          {
            method: 'PATCH',
            body: JSON.stringify({ username, displayName: name, bio: user.bio, visibility }),
          },
          session.csrfToken,
        );
        // Opening an untouched private profile opens its sections too; own choices stay.
        if (
          visibility !== 'PRIVATE' &&
          visibility !== user.visibility &&
          privacySections.every((section) => user.privacy[section] === 'PRIVATE')
        )
          await actions.preferences({
            privacy: Object.fromEntries(
              privacySections.map((section) => [section, visibility]),
            ) as PrivacySettings,
          });
        await Promise.all([
          client.invalidateQueries({ queryKey: ['session'] }),
          client.invalidateQueries({ queryKey: ['user'] }),
          client.invalidateQueries({ queryKey: ['onboarding'] }),
        ]);
      }
      onNext();
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 409)
        await client.invalidateQueries({ queryKey: ['handle-check'] });
      setFailure(describe(problem));
    } finally {
      setBusy(false);
    }
  }
  const hint: { key: MessageKey; tone: 'ok' | 'error' | '' } =
    state === 'FREE'
      ? { key: 'onb.handle.free', tone: 'ok' }
      : state === 'TAKEN'
        ? { key: 'onb.handle.taken', tone: 'error' }
        : state === 'RESERVED'
          ? { key: 'onb.handle.reserved', tone: 'error' }
          : state === 'INVALID' || (tried && !username)
            ? { key: 'settings.handleHint', tone: 'error' }
            : { key: 'onb.handle.hint', tone: '' };
  return (
    <form
      className="panel onb-panel"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="onb-identity">
        <Avatar name={displayName || user.displayName} src={user.avatarUrl} size="lg" />
        <div className="onb-identity-text">
          <strong>{displayName || t('settings.displayName')}</strong>
          <span>@{username || '…'}</span>
        </div>
      </div>
      <div className="onb-columns">
        <div className="field">
          <label htmlFor="onb-name">{t('settings.displayName')}</label>
          <input
            id="onb-name"
            value={displayName}
            maxLength={60}
            autoComplete="nickname"
            aria-invalid={tried && !nameOk}
            aria-describedby="onb-name-hint"
            onChange={(event) => setDisplayName(event.target.value)}
          />
          <p className={tried && !nameOk ? 'field-error' : 'field-hint'} id="onb-name-hint">
            {tried && !nameOk ? t('settings.displayNameError') : t('onb.name.displayHint')}
          </p>
        </div>
        <div className="field">
          <label htmlFor="onb-handle">{t('onb.handle.label')}</label>
          <div className="input-prefix">
            <span aria-hidden="true">@</span>
            <input
              id="onb-handle"
              value={username}
              maxLength={24}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              disabled={start.isPending}
              aria-invalid={hint.tone === 'error'}
              aria-describedby="onb-handle-hint"
              onChange={(event) => setTyped(event.target.value.toLowerCase().replace(/\s+/g, '_'))}
            />
          </div>
          <p
            className={hint.tone === 'error' ? 'field-error' : 'field-hint'}
            data-tone={hint.tone || undefined}
            id="onb-handle-hint"
            role="status"
          >
            {hint.tone === 'ok' && <Check size={15} strokeWidth={2.6} aria-hidden="true" />}{' '}
            {t(hint.key)}
          </p>
          {suggestions.length > 0 && (
            <div className="onb-suggestions">
              <span>{t('onb.handle.suggestions')}</span>
              {suggestions.map((handle) => (
                <button
                  key={handle}
                  type="button"
                  className="chip"
                  aria-pressed={username === handle}
                  onClick={() => setTyped(handle)}
                >
                  {handle}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <fieldset className="field">
        <legend className="field-label">{t('onb.visibility.label')}</legend>
        <div className="choice-cards onb-choices">
          {visibilityOptions.map((option) => (
            <label
              key={option.value}
              className={'choice-card' + (visibility === option.value ? ' is-on' : '')}
            >
              <input
                type="radio"
                name="onb-visibility"
                value={option.value}
                checked={visibility === option.value}
                onChange={() => setVisibility(option.value)}
              />
              <option.icon size={18} aria-hidden="true" />
              <span>
                <strong>{t(option.key)}</strong>
                <span>{t(option.hint)}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="field-hint">{t('onb.visibility.hint')}</p>
      </fieldset>
      {failure && (
        <p className="form-error" role="alert">
          {failure}
        </p>
      )}
      <StepActions onBack={onBack}>
        <Button type="submit" disabled={busy || start.isPending || blocked}>
          <NextLabel busy={busy} />
        </Button>
      </StepActions>
    </form>
  );
}
