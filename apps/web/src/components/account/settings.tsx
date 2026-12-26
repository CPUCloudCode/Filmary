'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  BIO_MAX,
  locales,
  profileInput,
  type ShelfStyle,
  type UserAccent,
  type Profile,
  type ProfileInput,
  type ScoreFormat,
  type UserRef,
} from '@taleshelf/contracts';
import {
  Bell,
  Eye,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserRound,
  ListChecks,
  ArrowDownUp,
  MonitorPlay,
  Link2,
  Code2,
  Info,
} from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import { api } from '@taleshelf/ui/api';
import { onboardingHref } from '../../lib/onboarding';
import { OnboardingCard } from '../onboarding/onboarding-card';
import { ShelfStylePicker } from '../shelf/shelf-style';
import { AccentField, ScoreField, ThemeField, visibilityOptions } from './appearance-fields';
import { useActions, useLists } from '../../lib/hooks';
import { useI18n, type MessageKey } from '../../i18n';
import { localeNames } from '../../i18n/core';
import { useSession } from '../shell/providers';
import { LoginPrompt, PageHeader } from '../shared/feedback/states';
import { Avatar } from '../shared/media/media';
import { ImageUpload } from '../shared/forms/image-upload';
import { BioEditor } from './bio-editor';
import { NotificationSettingsSection } from '../shell/notifications';
import { TimeZoneSection } from './timezone-settings';
import { useConfirm } from '../shared/feedback/confirm';
import { useToast } from '../shared/feedback/toast';
import { ExternalMediaSettings } from '../shared/media/external-media';
import { PrivacySettings, FriendsSettings, QuickAddSettings } from '../profile/privacy';
import { DataTransfersSection } from './data-transfers';
import { TraktSettingsSection } from './connections/trakt-settings';
import { DataResetSection } from './data-reset';
import { BlindRatingsSettings } from '../planning/watch-tools';
import { CriteriaAutoSwitch } from '../library/editor/list-editor';
import { CriteriaSettingsSection } from './criteria-settings';
import { StatsLayoutSettings } from '../profile/stats-layout-editor';
import { FavoritesLayoutSettings } from '../profile/favorites-layout-settings';
import { HardcoverSettingsSection } from './connections/hardcover-settings';
import { TmdbSettingsSection } from './connections/tmdb-settings';
import { EpisodeShieldSettings } from '../reviews/spoiler-gate';
import { VerificationSettingsSection } from '../profile/verification-settings';
import { StreamingSettingsSection } from '../planning/streaming';
import { SubscriptionValuePanel } from '../planning/subscription-value';
import { DeleteAccountSection, SessionsSection } from './account';
import { SecuritySections } from './security';
import { DeveloperSettings } from '../developer/developer-settings';
import { AboutSection } from './about-app';
import {
  SettingsSaveBar,
  SettingsSaveContext,
  useSettingsSave,
  useUnsavedSettings,
} from './settings-save';

type Section =
  | 'profile'
  | 'privacy'
  | 'notifications'
  | 'appearance'
  | 'lists'
  | 'streaming'
  | 'connections'
  | 'developer'
  | 'data'
  | 'account'
  | 'about';
const sections: { id: Section; key: MessageKey; icon: typeof UserRound }[] = [
  { id: 'profile', key: 'settings.profile', icon: UserRound },
  { id: 'privacy', key: 'privacy.title', icon: Lock },
  { id: 'notifications', key: 'settings.notifications', icon: Bell },
  { id: 'appearance', key: 'settings.appearance', icon: Palette },
  { id: 'lists', key: 'settings.lists', icon: ListChecks },
  { id: 'streaming', key: 'settings.streaming', icon: MonitorPlay },
  { id: 'connections', key: 'settings.connections', icon: Link2 },
  { id: 'developer', key: 'developer.title', icon: Code2 },
  { id: 'data', key: 'transfer.title', icon: ArrowDownUp },
  { id: 'account', key: 'settings.account', icon: ShieldCheck },
  { id: 'about', key: 'about.section', icon: Info },
];
export function SettingsPage() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const raw = params.get('section');
  const section: Section = sections.some((item) => item.id === raw) ? (raw as Section) : 'profile';
  const layout = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();
  const { unsaved, register } = useUnsavedSettings();
  async function open(next: Section) {
    if (
      next !== section &&
      unsaved.length &&
      !(await confirm({ message: t('settings.leaveUnsaved'), action: t('form.discard') }))
    )
      return;
    router.replace(path + (next === 'profile' ? '' : '?section=' + next), { scroll: false });
    // A new section starts at its top, not at the old section's scroll position.
    if ((layout.current?.getBoundingClientRect().top ?? 0) < 0)
      window.scrollTo({ top: 0, behavior: 'instant' });
  }
  if (loading)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" role="status" aria-label={t('common.loading')} />
      </div>
    );
  if (!session.user)
    return (
      <div className="container page narrow">
        <PageHeader title={t('settings.title')} description={t('settings.description')} />
        <div className="settings">
          <LanguageSection />
          <AboutSection />
          <LoginPrompt
            title={t('settings.title')}
            text={t('settings.loginText')}
            returnTo={section === 'developer' ? '/settings?section=developer' : '/settings'}
          />
        </div>
      </div>
    );
  const user = session.user;
  return (
    <div className="container page">
      <PageHeader
        title={t('settings.title')}
        description={t('settings.description')}
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href={'/u/' + user.username}>
              <Eye size={15} /> {t('settings.viewProfile')}
            </Link>
          </Button>
        }
      />
      <OnboardingCard />
      <div className="settings-layout" ref={layout}>
        <nav className="settings-nav" aria-label={t('settings.title')}>
          {sections.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={section === item.id ? 'page' : undefined}
              onClick={() => void open(item.id)}
            >
              <item.icon size={16} aria-hidden="true" /> {t(item.key)}
            </button>
          ))}
        </nav>
        <SettingsSaveContext.Provider value={register}>
          <div className="settings-column">
            <div className="settings">
              {section === 'profile' && (
                <>
                  <section className="panel settings-section" aria-labelledby="images-title">
                    <div className="settings-intro">
                      <h2 id="images-title">{t('settings.images')}</h2>
                      <p>{t('settings.imagesText')}</p>
                    </div>
                    <div className="settings-fields">
                      <ImageUpload
                        kind="avatar"
                        current={user.avatarUrl}
                        label={t('upload.avatar')}
                      />
                      <ImageUpload
                        kind="banner"
                        current={user.bannerUrl}
                        label={t('upload.banner')}
                      />
                    </div>
                  </section>
                  <ProfileForm user={user} csrfToken={session.csrfToken} />
                  <VerificationSettingsSection context="profile" />
                  {user.onboarded && <OnboardingSection />}
                </>
              )}
              {section === 'appearance' && (
                <>
                  <AccentSection current={user.accent} />
                  <ShelfSection current={user.shelfStyle} />
                  <StatsLayoutSettings current={user.statsLayout} />
                  <FavoritesLayoutSettings current={user.favoritesLayout} />
                  <Appearance />
                  <LanguageSection />
                  <TimeZoneSection current={user.timezone} />
                </>
              )}
              {section === 'privacy' && (
                <>
                  <PrivacySettings user={user} />
                  <ExternalMediaSettings />
                  <FriendsSettings user={user} />
                </>
              )}
              {section === 'notifications' && <NotificationSettingsSection />}
              {section === 'lists' && (
                <>
                  <ScoreSection current={user.scoreFormat} />
                  <CriteriaSettingsSection />
                  <BlindRatingsSettings />
                  <EpisodeShieldSettings />
                  <QuickAddSettings user={user} />
                  <ListsSection />
                </>
              )}
              {section === 'streaming' && (
                <>
                  <StreamingSettingsSection />
                  <SubscriptionValuePanel />
                </>
              )}
              {section === 'account' && (
                <>
                  <SecuritySections />
                  <VerificationSettingsSection context="account" />
                  <SessionsSection />
                  <BlockedSection />
                  <DeleteAccountSection />
                </>
              )}
              {section === 'connections' && (
                <>
                  <section className="panel settings-section">
                    <div className="settings-intro">
                      <h2>{t('security.providers')}</h2>
                      <p>{t('security.connectionsLoginText')}</p>
                    </div>
                    <Button asChild variant="secondary">
                      <a href="/settings?section=account">{t('security.providers')}</a>
                    </Button>
                  </section>
                  <TmdbSettingsSection />
                  <HardcoverSettingsSection />
                  <TraktSettingsSection />
                </>
              )}
              {section === 'developer' && <DeveloperSettings key={user.id} />}
              {section === 'about' && <AboutSection />}
              {section === 'data' && (
                <>
                  <StatsSection />
                  <DataTransfersSection profileVisibility={user.visibility} />
                  <DataResetSection />
                </>
              )}
            </div>
            <SettingsSaveBar unsaved={unsaved} />
          </div>
        </SettingsSaveContext.Provider>
      </div>
    </div>
  );
}
function ProfileForm({ user, csrfToken }: { user: Profile; csrfToken: string | null }) {
  const { t, error: describe } = useI18n();
  const queryClient = useQueryClient();
  const toast = useToast();
  const form = useForm<ProfileInput>({
    resolver: zodResolver(profileInput),
    defaultValues: {
      username: user.username,
      displayName: user.displayName,
      bio: user.bio,
      visibility: user.visibility,
    },
  });
  // The bio editor is controlled; registering keeps it part of validation and submit.
  useEffect(() => {
    form.register('bio');
  }, [form]);
  const name = form.watch('displayName');
  const bio = form.watch('bio');
  const visibility = form.watch('visibility');
  async function submit(value: ProfileInput) {
    try {
      await api('/me', { method: 'PATCH', body: JSON.stringify(value) }, csrfToken);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['session'] }),
        queryClient.invalidateQueries({ queryKey: ['user'] }),
      ]);
      form.reset(value);
      toast(t('settings.saved'));
    } catch (failure) {
      toast(describe(failure), 'error');
    }
  }
  const { errors, isDirty, isSubmitting } = form.formState;
  const save = form.handleSubmit(submit, (invalid) => {
    // The form focuses its first wrong field by itself; only the bio editor has none to focus.
    if (invalid.bio && !invalid.displayName && !invalid.username)
      document.getElementById('bio-hint')?.scrollIntoView({ block: 'center' });
  });
  useSettingsSave({
    label: t('settings.profile'),
    dirty: isDirty,
    save,
    discard: () => form.reset(),
  });
  return (
    <form
      className="panel settings-section"
      onSubmit={save}
      aria-labelledby="profile-title"
      noValidate
    >
      <div className="settings-intro">
        <h2 id="profile-title">{t('settings.profile')}</h2>
        <p>{t('settings.profileText')}</p>
        <div className="settings-preview">
          <Avatar name={name || user.displayName} src={user.avatarUrl} size="lg" />
          <span>
            <strong>{name || user.displayName}</strong>
            <span>@{form.watch('username')}</span>
          </span>
        </div>
      </div>
      <div className="settings-fields">
        <div className="field">
          <label htmlFor="displayName">{t('settings.displayName')}</label>
          <input
            id="displayName"
            {...form.register('displayName')}
            maxLength={60}
            aria-invalid={!!errors.displayName}
          />
          {errors.displayName && <p className="field-error">{t('settings.displayNameError')}</p>}
        </div>
        <div className="field">
          <label htmlFor="username">{t('settings.handle')}</label>
          <div className="input-prefix">
            <span aria-hidden="true">@</span>
            <input
              id="username"
              {...form.register('username')}
              maxLength={24}
              aria-describedby="username-hint"
              aria-invalid={!!errors.username}
            />
          </div>
          <p className="field-hint" id="username-hint">
            {t('settings.handleHint')}
          </p>
          {errors.username && <p className="field-error">{t('settings.handleError')}</p>}
        </div>
        <div className="field">
          <BioEditor
            label={t('settings.bio')}
            value={bio}
            onChange={(value) =>
              form.setValue('bio', value, { shouldDirty: true, shouldValidate: !!errors.bio })
            }
            invalid={!!errors.bio}
            describedBy="bio-hint"
          />
          <div className="bio-hint-row">
            <p className="field-hint" id="bio-hint">
              {t('settings.bioHint')}
            </p>
            <span
              className={'bio-count' + (bio.length > BIO_MAX * 0.9 ? ' is-near' : '')}
              aria-live="polite"
            >
              {bio.length.toLocaleString()} / {BIO_MAX.toLocaleString()}
            </span>
          </div>
          {errors.bio && <p className="field-error">{t('settings.bioError')}</p>}
        </div>
        <fieldset className="field">
          <legend className="field-label">{t('settings.visibility')}</legend>
          <div className="choice-cards">
            {visibilityOptions.map((option) => (
              <label
                key={option.value}
                className={'choice-card' + (visibility === option.value ? ' is-on' : '')}
              >
                <input type="radio" value={option.value} {...form.register('visibility')} />
                <option.icon size={18} aria-hidden="true" />
                <span>
                  <strong>{t(option.key)}</strong>
                  <span>{t(option.hint)}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="field-hint">{t('settings.visibilityHint')}</p>
        </fieldset>
        {/* Keeps "Enter saves" in the text fields; the visible button is in the save bar. */}
        <button type="submit" hidden disabled={!isDirty || isSubmitting} />
      </div>
    </form>
  );
}
function AccentSection({ current }: { current: UserAccent }) {
  const { t } = useI18n();
  return (
    <section className="panel settings-section" aria-labelledby="accent-title">
      <div className="settings-intro">
        <h2 id="accent-title">{t('settings.accent')}</h2>
        <p>{t('settings.accentText')}</p>
      </div>
      <AccentField current={current} labelledBy="accent-title" />
    </section>
  );
}
function ShelfSection({ current }: { current: ShelfStyle }) {
  const { t } = useI18n();
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="shelf-style-title">
      <div className="settings-intro">
        <h2 id="shelf-style-title">{t('shelf.designTitle')}</h2>
        <p>{t('shelf.designText')}</p>
      </div>
      <ShelfStylePicker current={current} label={t('shelf.designTitle')} />
    </section>
  );
}
function ScoreSection({ current }: { current: ScoreFormat }) {
  const { t } = useI18n();
  return (
    <section className="panel settings-section" aria-labelledby="score-title">
      <div className="settings-intro">
        <h2 id="score-title">{t('settings.scoring')}</h2>
        <p>{t('settings.scoringText')}</p>
      </div>
      <div className="settings-fields">
        <ScoreField current={current} labelledBy="score-title" />
        <CriteriaAutoSwitch />
      </div>
    </section>
  );
}
/** Watch time is computed live; this re-applies current runtimes to stored viewings. */
function StatsSection() {
  const { t, tp, error: describe } = useI18n();
  const actions = useActions();
  const toast = useToast();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ updated: number; missing: number } | null>(null);
  async function recalculate() {
    setRunning(true);
    try {
      const value = await actions.recalculate();
      setResult(value);
      toast(
        value.updated ? tp('settings.statsUpdated', value.updated) : t('settings.statsCurrent'),
      );
    } catch (failure) {
      toast(describe(failure), 'error');
    } finally {
      setRunning(false);
    }
  }
  return (
    <section className="panel settings-section is-stacked" aria-labelledby="stats-title">
      <div className="settings-intro">
        <h2 id="stats-title">{t('settings.statsTitle')}</h2>
        <p>{t('settings.statsText')}</p>
      </div>
      <div className="settings-actions">
        <Button variant="secondary" onClick={() => void recalculate()} disabled={running}>
          <RefreshCw size={16} className={running ? 'spin' : undefined} />
          {running ? t('settings.statsRunning') : t('settings.statsButton')}
        </Button>
        {result && (
          <p className="field-hint" role="status">
            {result.updated
              ? tp('settings.statsUpdated', result.updated)
              : t('settings.statsCurrent')}
            {result.missing ? ' · ' + tp('settings.statsMissing', result.missing) : ''}
          </p>
        )}
      </div>
    </section>
  );
}
function ListsSection() {
  const { t, tp, error: describe } = useI18n();
  const lists = useLists();
  const actions = useActions();
  const toast = useToast();
  const [name, setName] = useState('');
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  async function create() {
    if (!name.trim()) return;
    try {
      const list = await actions.createList({ name: name.trim() });
      toast(t('lists.created', { name: list.name }));
      setName('');
    } catch (failure) {
      toast(describe(failure), 'error');
    }
  }
  return (
    <section className="panel settings-section" aria-labelledby="lists-title">
      <div className="settings-intro">
        <h2 id="lists-title">{t('lists.title')}</h2>
        <p>{t('settings.listsText')}</p>
      </div>
      <div className="settings-fields">
        {lists.data?.items.length ? (
          <ul className="settings-lists">
            {lists.data.items.map((list) => (
              <li key={list.id}>
                <span className="settings-list-name">
                  {list.private ? <Lock size={14} aria-label={t('lists.private')} /> : null}
                  <Link href={'/library?list=' + list.id}>{list.name}</Link>
                  <span className="muted small">{tp('common.titles', list.count)}</span>
                </span>
                <label className="check-row small">
                  <input
                    type="checkbox"
                    checked={list.private}
                    onChange={(event) =>
                      void actions
                        .updateList(list.id, { private: event.target.checked })
                        .catch((failure: unknown) => toast(describe(failure), 'error'))
                    }
                  />
                  {t('lists.private')}
                </label>
                <button
                  type="button"
                  className="icon-button small is-danger"
                  aria-label={t('lists.deleteTitle', { name: list.name })}
                  onClick={() => setRemoving({ id: list.id, name: list.name })}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        ) : lists.data ? (
          <p className="muted small">{t('lists.none')}</p>
        ) : null}
        <div className="inline-field">
          <input
            type="text"
            value={name}
            maxLength={60}
            placeholder={t('lists.newPlaceholder')}
            aria-label={t('lists.new')}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && void create()}
          />
          <Button variant="secondary" onClick={() => void create()} disabled={!name.trim()}>
            {t('lists.add')}
          </Button>
        </div>
      </div>
      <Dialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('lists.deleteTitle', { name: removing?.name ?? '' })}
        size="sm"
      >
        <p className="muted">{t('lists.deleteText')}</p>
        <div className="button-row end">
          <Button variant="ghost" onClick={() => setRemoving(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={() =>
              removing &&
              void actions
                .deleteList(removing.id)
                .then(() => {
                  toast(t('lists.deleted', { name: removing.name }));
                  setRemoving(null);
                })
                .catch((failure: unknown) => toast(describe(failure), 'error'))
            }
          >
            <Trash2 size={15} /> {t('common.remove')}
          </Button>
        </div>
      </Dialog>
    </section>
  );
}
function BlockedSection() {
  const { t, error } = useI18n();
  const { session } = useSession();
  const actions = useActions();
  const toast = useToast();
  const blocks = useQuery({
    queryKey: ['user', 'blocks', session.user?.id],
    queryFn: () => api<{ items: UserRef[] }>('/me/blocks'),
  });
  return (
    <section
      className={'panel settings-section' + (blocks.data?.items.length === 0 ? ' is-stacked' : '')}
      aria-labelledby="blocked-title"
    >
      <div className="settings-intro">
        <h2 id="blocked-title">{t('settings.blocked')}</h2>
        <p>{t('settings.blockedText')}</p>
      </div>
      <div className="settings-fields">
        {blocks.data?.items.length ? (
          <ul className="settings-lists">
            {blocks.data.items.map((user) => (
              <li key={user.username}>
                <span className="settings-list-name">
                  <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
                  <span>
                    <strong>{user.displayName}</strong>{' '}
                    <span className="muted small">@{user.username}</span>
                  </span>
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void actions
                      .block(user.username, false)
                      .then(() => toast(t('social.unblocked', { name: user.displayName })))
                      .catch((failure: unknown) => toast(error(failure), 'error'))
                  }
                >
                  {t('social.unblock')}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">{t('settings.blockedNone')}</p>
        )}
      </div>
    </section>
  );
}
function LanguageSection() {
  const { t, locale, setLocale } = useI18n();
  return (
    <section className="panel settings-section" aria-labelledby="language-title">
      <div className="settings-intro">
        <h2 id="language-title">{t('settings.language')}</h2>
        <p>{t('settings.languageText')}</p>
      </div>
      <div
        className="theme-options language-options"
        role="radiogroup"
        aria-labelledby="language-title"
      >
        {locales.map((code) => (
          <button
            key={code}
            type="button"
            role="radio"
            lang={code}
            aria-checked={locale === code}
            className="theme-option"
            onClick={() => setLocale(code)}
          >
            <span className="language-flag">{code.toUpperCase()}</span>
            {localeNames[code]}
          </button>
        ))}
      </div>
    </section>
  );
}
function Appearance() {
  const { t } = useI18n();
  return (
    <section className="panel settings-section" aria-labelledby="appearance-title">
      <div className="settings-intro">
        <h2 id="appearance-title">{t('settings.theme')}</h2>
        <p>{t('settings.appearanceText')}</p>
      </div>
      <ThemeField labelledBy="appearance-title" />
    </section>
  );
}
/** The first steps stay available: name, look, interests, import. */
function OnboardingSection() {
  const { t } = useI18n();
  return (
    <section className="panel settings-section is-row" aria-labelledby="onboarding-title">
      <div className="settings-intro">
        <h2 id="onboarding-title">{t('onb.settingsTitle')}</h2>
        <p>{t('onb.settingsText')}</p>
      </div>
      <div className="settings-actions">
        <Button asChild variant="secondary">
          <Link href={onboardingHref('name', '/settings')}>{t('onb.settingsButton')}</Link>
        </Button>
      </div>
    </section>
  );
}
