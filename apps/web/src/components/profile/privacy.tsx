'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Check, Globe2, Lock, Users, UserPlus } from 'lucide-react';
import { Button, Menu, MenuContent, MenuItem, MenuTrigger } from '@taleshelf/ui';
import {
  privacySections,
  type Profile,
  type PublicProfile,
  type FriendItem,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useActions } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { VisibilityPicker } from '../shared/forms/fields';
import { Avatar } from '../shared/media/media';
import { useToast } from '../shared/feedback/toast';
import { ErrorState } from '../shared/feedback/states';
import { useSettingsSave } from '../account/settings-save';

export function PrivacySettings({ user }: { user: Profile }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [privacy, setPrivacy] = useState(user.privacy);
  const [visibility, setVisibility] = useState(user.visibility);
  const [criteriaVisibility, setCriteriaVisibility] = useState(user.criteriaVisibility);
  const [notesVisibility, setNotesVisibility] = useState(user.notesVisibility);
  const [busy, setBusy] = useState(false);
  const discard = () => {
    setPrivacy(user.privacy);
    setVisibility(user.visibility);
    setCriteriaVisibility(user.criteriaVisibility);
    setNotesVisibility(user.notesVisibility);
  };
  async function save() {
    setBusy(true);
    try {
      await actions.preferences({ privacy, visibility, criteriaVisibility, notesVisibility });
      toast(t('privacy.saved'));
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  }
  useSettingsSave({
    label: t('privacy.title'),
    dirty:
      privacySections.some((section) => privacy[section] !== user.privacy[section]) ||
      visibility !== user.visibility ||
      criteriaVisibility !== user.criteriaVisibility ||
      notesVisibility !== user.notesVisibility,
    save,
    discard,
  });
  return (
    <section className="panel settings-section" aria-labelledby="privacy-title">
      <div className="settings-intro">
        <h2 id="privacy-title">{t('privacy.title')}</h2>
        <p>{t('privacy.description')}</p>
      </div>
      <div className="settings-fields">
        <div className="privacy-row profile-privacy-row">
          <span className="field-label">{t('settings.visibility')}</span>
          <VisibilityPicker
            label={t('settings.visibility')}
            value={visibility}
            onChange={setVisibility}
            disabled={busy}
          />
        </div>
        {privacySections.map((section) => (
          <div className="privacy-row" key={section}>
            <span className="field-label">{t(('privacy.' + section) as MessageKey)}</span>
            <VisibilityPicker
              label={t(('privacy.' + section) as MessageKey)}
              value={privacy[section]}
              onChange={(value) => setPrivacy({ ...privacy, [section]: value })}
              disabled={busy}
            />
          </div>
        ))}
        <div className="privacy-subhead">
          <h3>{t('extras.settingsTitle')}</h3>
          <p className="field-hint">{t('extras.settingsHint')}</p>
        </div>
        <div className="privacy-row">
          <span className="field-label">{t('extras.criteria')}</span>
          <VisibilityPicker
            label={t('extras.criteria')}
            value={criteriaVisibility}
            onChange={setCriteriaVisibility}
            disabled={busy}
          />
        </div>
        <div className="privacy-row">
          <span className="field-label">{t('extras.notes')}</span>
          <VisibilityPicker
            label={t('extras.notes')}
            value={notesVisibility}
            onChange={setNotesVisibility}
            disabled={busy}
          />
        </div>
      </div>
    </section>
  );
}
export function QuickAddSettings({ user }: { user: Profile }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(user.quickAdd);
  useEffect(() => setEnabled(user.quickAdd), [user.quickAdd]);
  return (
    <section className="panel settings-section is-stacked">
      <div className="settings-intro">
        <h2>{t('quickAdd.title')}</h2>
        <p>{t('quickAdd.description')}</p>
      </div>
      <label className="switch-row setting-switch">
        <span>{t('quickAdd.label')}</span>
        <input
          role="switch"
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) => {
            const next = event.target.checked;
            setEnabled(next);
            setBusy(true);
            void actions
              .preferences({ quickAdd: next })
              .then(() => toast(t('settings.saved')))
              .catch((failure: unknown) => {
                setEnabled(user.quickAdd);
                toast(error(failure), 'error');
              })
              .finally(() => setBusy(false));
          }}
        />
        <span className="switch-track" aria-hidden="true" />
      </label>
    </section>
  );
}
export function FriendButton({ profile }: { profile: PublicProfile }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const state = profile.relation.friendship;
  function run(action: 'request' | 'accept' | 'remove', done?: string) {
    setBusy(true);
    void actions
      .friendship(profile.username, action)
      .then(() => done && toast(done))
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(false));
  }
  if (state === 'FRIENDS' || state === 'OUTGOING')
    return (
      <Menu>
        <MenuTrigger asChild>
          <Button variant="secondary" size="sm" disabled={busy} data-tip={t('friends.explain')}>
            {state === 'FRIENDS' ? <Check size={15} /> : <UserPlus size={15} />}
            {t(state === 'FRIENDS' ? 'friends.connected' : 'friends.outgoing')}
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem
            className="menu-item-danger"
            onSelect={() =>
              run('remove', state === 'OUTGOING' ? t('notif.withdrawnToast') : undefined)
            }
          >
            {t(state === 'FRIENDS' ? 'friends.remove' : 'notif.withdraw')}
          </MenuItem>
        </MenuContent>
      </Menu>
    );
  if (state === 'INCOMING')
    return (
      <>
        <Button
          size="sm"
          disabled={busy}
          data-tip={t('friends.explain')}
          onClick={() => run('accept', t('notif.acceptedToast', { name: profile.displayName }))}
        >
          <Check size={15} />
          {t('friends.accept')}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => run('remove', t('notif.declinedToast'))}
        >
          {t('notif.decline')}
        </Button>
      </>
    );
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={busy}
      data-tip={t('friends.explain')}
      onClick={() => run('request', t('friends.outgoing'))}
    >
      <UserPlus size={15} />
      {t('friends.request')}
    </Button>
  );
}
export function FriendsSettings({ user }: { user: Profile }) {
  const { t, error } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ['friends', user.id],
    queryFn: () => api<{ items: FriendItem[] }>('/me/friends'),
  });
  function run(username: string, action: 'accept' | 'remove') {
    setBusy(true);
    void actions
      .friendship(username, action)
      .then(() => query.refetch())
      .catch((failure: unknown) => toast(error(failure), 'error'))
      .finally(() => setBusy(false));
  }
  return (
    <section
      className={'panel settings-section' + (query.data?.items.length === 0 ? ' is-stacked' : '')}
    >
      <div className="settings-intro">
        <h2>{t('friends.title')}</h2>
        <p>{t('friends.description')}</p>
      </div>
      <div className="settings-fields">
        {query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !query.data ? (
          <div className="skeleton skeleton-block" />
        ) : query.data.items.length ? (
          <ul className="friend-requests">
            {query.data.items.map((item) => (
              <li key={item.user.username}>
                <Avatar src={item.user.avatarUrl} name={item.user.displayName} />
                <div className="friend-name">
                  <Link href={'/u/' + item.user.username}>{item.user.displayName}</Link>
                  <span className="field-hint">
                    {t(
                      item.state === 'INCOMING'
                        ? 'friends.incoming'
                        : item.state === 'OUTGOING'
                          ? 'friends.outgoing'
                          : 'friends.connected',
                    )}
                  </span>
                </div>
                <div className="button-row">
                  {item.state === 'INCOMING' && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => run(item.user.username, 'accept')}
                    >
                      {t('friends.accept')}
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => run(item.user.username, 'remove')}
                  >
                    {t(item.state === 'INCOMING' ? 'friends.reject' : 'friends.remove')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">{t('friends.empty')}</p>
        )}
      </div>
    </section>
  );
}
export function LockedSection() {
  const { t } = useI18n();
  return (
    <div className="privacy-locked panel">
      <div className="privacy-locked-art" aria-hidden="true">
        <Globe2 />
        <Users />
        <Lock />
      </div>
      <Lock size={22} />
      <h2>{t('privacy.locked')}</h2>
      <p>{t('privacy.lockedHint')}</p>
    </div>
  );
}
