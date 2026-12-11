'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  CalendarDays,
  Flag,
  MessagesSquare,
  PenSquare,
  Pipette,
  Settings2,
  Trash2,
  Users,
} from 'lucide-react';
import { Button, Dialog } from '@filmary/ui';
import {
  accentColor,
  type BookDetail,
  type CommunityAccent,
  type ChannelIcon as ChannelIconKey,
  type ForumChannelDetail,
  type ForumSort,
  type ForumWindow,
} from '@filmary/contracts';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@filmary/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { Avatar } from '../shared/media/media';
import { Markdown } from '../shared/media/markdown';
import { useToast } from '../shared/feedback/toast';
import { FormBack, FormCancel, useLeaveGuard } from '../shared/forms/form-exit';
import { ShareButton } from '../discovery/share';
import {
  ChannelFeedGate,
  CommunityBadges,
  CommunityMetaFields,
  emptyMeta,
  JoinControl,
  MembersButton,
  metaOf,
  type CommunityMeta,
} from './community-extras';
import { EmptyState, ErrorState, LoginPrompt } from '../shared/feedback/states';
import { ChannelIconPicker } from './channel-avatar';
import { ImageUpload } from '../shared/forms/image-upload';
import { ReferenceChips, referenceInput, useForum } from './forum-shared';
import { accentProps } from '../../lib/community-accent';
import { useChannel } from './forum-queries';
import { Feed, SortBar } from './forum-feed';
import { useChannelText, OfficialBadge, ChannelIcon } from './forum-channel-cards';

export function ChannelAbout({ channel }: { channel: ForumChannelDetail }) {
  const { t, tp, f } = useI18n();
  const { description, rules } = useChannelText()(channel);
  return (
    <>
      <section className="panel forum-side-card" aria-labelledby="about-title">
        <h2 id="about-title">{t('forum.about')}</h2>
        {channel.official && <OfficialBadge />}
        {description && <p className="channel-desc">{description}</p>}
        {channel.references.length > 0 && <ReferenceChips items={channel.references} large />}
        <dl className="channel-stats">
          <div>
            <dt>{tp('forum.members', channel.memberCount)}</dt>
            <dd>{f.number(channel.memberCount)}</dd>
          </div>
          <div>
            <dt>{tp('forum.posts', channel.postCount)}</dt>
            <dd>{f.number(channel.postCount)}</dd>
          </div>
        </dl>
        <p className="muted small channel-created">
          <CalendarDays size={14} aria-hidden="true" />{' '}
          {t('forum.created', { date: f.date(channel.createdAt) ?? '' })}
        </p>
      </section>
      <section className="panel forum-side-card" aria-labelledby="rules-title">
        <h2 id="rules-title">{t('forum.rules')}</h2>
        {rules && <Markdown text={rules} className="channel-rules" />}
        <p className="muted small channel-guidelines">
          {t('guidelines.forumHint')}{' '}
          <Link href="/guidelines" className="text-link">
            {t('guidelines.title')}
          </Link>
        </p>
      </section>
      <section className="panel forum-side-card" aria-labelledby="mods-title">
        <h2 id="mods-title">{t('forum.moderators')}</h2>
        {channel.official && !channel.moderators.length && (
          <p className="muted small">{t('forum.officialModeration')}</p>
        )}
        <ul className="mod-list">
          {channel.moderators.map((mod) => (
            <li key={mod.username}>
              <Link href={'/u/' + mod.username}>
                <Avatar name={mod.displayName} src={mod.avatarUrl} size="sm" />
                <span>{mod.displayName}</span>
              </Link>
              <span className="chip chip-soft">
                {mod.role === 'OWNER' ? t('forum.ownerTag') : t('forum.modTag')}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function ChannelSettings({ channel }: { channel: ForumChannelDetail }) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: channel.name,
    description: channel.description,
    rules: channel.rules,
    accent: channel.accent,
    icon: channel.icon,
  });
  const [meta, setMeta] = useState<CommunityMeta>(() => metaOf(channel));
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Settings2 size={15} /> {t('forum.settings')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={t('forum.settings')} size="lg">
        <form
          className="forum-form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            void send('/channels/' + channel.slug, 'PATCH', {
              ...form,
              kind: meta.kind,
              focus: meta.focus,
              tags: meta.tags,
              language: meta.language,
              references: meta.references.map(referenceInput),
              ...(channel.canManage
                ? {
                    access: meta.access,
                    ...(meta.access === 'PASSWORD' && meta.password
                      ? { password: meta.password }
                      : {}),
                  }
                : {}),
            })
              .then(() => {
                toast(t('forum.saved'));
                setOpen(false);
              })
              .catch((failure: unknown) => toast(error(failure), 'error'))
              .finally(() => setBusy(false));
          }}
        >
          <ChannelFields
            form={form}
            onChange={setForm}
            picture={
              <>
                <ImageUpload
                  kind="avatar"
                  current={channel.image}
                  label={t('forum.fieldImage')}
                  hint={t('forum.pictureHint')}
                  savedMessage={t('forum.imageSaved')}
                  onUpload={(blob) => send('/channels/' + channel.slug + '/image', 'PUT', blob)}
                  onRemove={() => send('/channels/' + channel.slug + '/image', 'DELETE')}
                />
                <ImageUpload
                  kind="banner"
                  current={channel.banner}
                  label={t('forum.fieldBanner')}
                  hint={t('forum.bannerHint')}
                  savedMessage={t('forum.bannerSaved')}
                  onUpload={(blob) => send('/channels/' + channel.slug + '/banner', 'PUT', blob)}
                  onRemove={() => send('/channels/' + channel.slug + '/banner', 'DELETE')}
                />
              </>
            }
          />
          <CommunityMetaFields
            value={meta}
            onChange={setMeta}
            canManage={channel.canManage}
            hasPassword={channel.access === 'PASSWORD'}
          />
          <div className="button-row end">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {t('common.save')}
            </Button>
          </div>
        </form>
        {channel.role === 'OWNER' && !channel.official && <DeleteChannel channel={channel} />}
      </Dialog>
    </>
  );
}
function DeleteChannel({ channel }: { channel: ForumChannelDetail }) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const router = useRouter();
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <section className="danger-zone" aria-labelledby="danger-title">
      <h3 id="danger-title">{t('forum.dangerZone')}</h3>
      <p>{t('forum.deleteChannelText')}</p>
      <div className="danger-row">
        <input
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder={channel.slug}
          aria-label={t('forum.fieldSlug')}
          autoComplete="off"
        />
        <Button
          variant="danger"
          disabled={busy || confirm.trim().toLowerCase() !== channel.slug}
          onClick={() => {
            setBusy(true);
            void send('/channels/' + channel.slug, 'DELETE', {
              confirm: confirm.trim().toLowerCase(),
            })
              .then(() => {
                toast(t('forum.channelDeleted'));
                router.push('/community');
              })
              .catch((failure: unknown) => {
                toast(error(failure), 'error');
                setBusy(false);
              });
          }}
        >
          <Trash2 size={15} /> {t('forum.deleteChannel')}
        </Button>
      </div>
    </section>
  );
}

export function ChannelPage({ slug }: { slug: string }) {
  const { t, tp } = useI18n();
  const text = useChannelText();
  const manage = useSearchParams().get('manage');
  const query = useChannel(slug);
  const [sort, setSort] = useState<ForumSort>('hot');
  const [window, setWindow] = useState<ForumWindow>('week');
  if (query.error)
    return (
      <div className="container page">
        {query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState icon={Users} title={t('forum.notFound')}>
            <Button asChild variant="secondary">
              <Link href="/community/channels">{t('forum.allChannels')}</Link>
            </Button>
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </div>
    );
  if (!query.data)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  const channel = query.data;
  return (
    <div className="forum-channel" {...accentProps(channel.accent)}>
      <div className={'channel-banner' + (channel.banner ? ' has-image' : '')} aria-hidden="true">
        {channel.banner && <img src={channel.banner} alt="" />}
      </div>
      <div className="container channel-head">
        <ChannelIcon channel={channel} large />
        <div className="channel-title">
          <h1>
            {text(channel).name}
            {channel.official && <OfficialBadge />}
          </h1>
          <p>
            c/{channel.slug} · {tp('forum.members', channel.memberCount)}
          </p>
          <CommunityBadges channel={channel} max={6} />
        </div>
        <div className="channel-actions action-row">
          {!channel.locked && !channel.ban && (channel.access === 'OPEN' || channel.role) && (
            <Button asChild variant="secondary" size="sm">
              <Link href={'/community/submit?c=' + channel.slug}>
                <PenSquare size={16} /> {t('forum.newPost')}
              </Link>
            </Button>
          )}
          <JoinControl channel={channel} />
          <ShareButton
            kind="community"
            target={channel.slug}
            title={text(channel).name}
            path={'/community/c/' + channel.slug}
            compact
          />
          {!channel.locked && (
            <MembersButton
              channel={channel}
              initialTab={
                channel.canModerate && manage === 'requests'
                  ? 'requests'
                  : channel.canModerate && manage === 'log'
                    ? 'log'
                    : channel.canModerate && manage === 'bans'
                      ? 'bans'
                      : manage === 'members'
                        ? 'members'
                        : undefined
              }
            />
          )}
          {channel.canModerate && <ChannelSettings channel={channel} />}
          {channel.canModerate && !!channel.openReports && (
            <Button asChild variant="ghost" size="sm" className="channel-reports">
              <Link href="/community/reports">
                <Flag size={15} /> {tp('forum.openReports', channel.openReports)}
              </Link>
            </Button>
          )}
        </div>
      </div>
      <div className="container page forum-layout">
        <main className="forum-main">
          <ChannelFeedGate channel={channel}>
            <SortBar sort={sort} window={window} onSort={setSort} onWindow={setWindow} />
            <Feed
              params={{ community: channel.slug, sort, t: window }}
              showCommunity={false}
              empty={
                <EmptyState icon={MessagesSquare} title={t('forum.empty')}>
                  <p>{t('forum.emptyText')}</p>
                  {!channel.ban && (
                    <Button asChild>
                      <Link href={'/community/submit?c=' + channel.slug}>{t('forum.newPost')}</Link>
                    </Button>
                  )}
                </EmptyState>
              }
            />
          </ChannelFeedGate>
        </main>
        <aside className="forum-side">
          <ChannelAbout channel={channel} />
        </aside>
      </div>
    </div>
  );
}

/* ---------- create channel ---------- */

type ChannelForm = {
  name: string;
  description: string;
  rules: string;
  accent: CommunityAccent;
  icon: ChannelIconKey;
};
function ChannelFields({
  form,
  onChange,
  picture,
}: {
  form: ChannelForm;
  onChange: (form: ChannelForm) => void;
  /** Upload field for an own picture, shown above the icon choice. */
  picture: ReactNode;
}) {
  const { t } = useI18n();
  const custom = form.accent.startsWith('#');
  // Remembers the own colour while trying the palette, so it is not lost on the way back.
  const [lastCustom, setLastCustom] = useState<CommunityAccent>(custom ? form.accent : '#2f9e8f');
  return (
    <>
      <div className="field">
        <label htmlFor="channel-name">{t('forum.fieldName')}</label>
        <input
          id="channel-name"
          value={form.name}
          maxLength={60}
          required
          minLength={3}
          onChange={(event) => onChange({ ...form, name: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor="channel-description">{t('forum.fieldDescription')}</label>
        <textarea
          id="channel-description"
          value={form.description}
          maxLength={500}
          rows={3}
          onChange={(event) => onChange({ ...form, description: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor="channel-rules">
          {t('forum.fieldRules')} <span className="muted">({t('forum.optional')})</span>
        </label>
        <textarea
          id="channel-rules"
          value={form.rules}
          maxLength={3000}
          rows={4}
          placeholder="1. …"
          onChange={(event) => onChange({ ...form, rules: event.target.value })}
        />
      </div>
      <fieldset className="field">
        <legend className="field-label">{t('forum.fieldAccent')}</legend>
        <div className="accent-swatches">
          {accentColor.options.map((color) => (
            <label key={color} className="accent-swatch" data-accent={color}>
              <input
                type="radio"
                name="channel-accent"
                value={color}
                checked={form.accent === color}
                onChange={() => onChange({ ...form, accent: color })}
              />
              <span aria-hidden="true" />
              <span className="sr-only">{color}</span>
            </label>
          ))}
          <label
            className={'accent-swatch is-custom' + (custom ? ' is-on' : '')}
            title={t('forum.customAccent')}
            {...(custom ? accentProps(form.accent) : {})}
          >
            <input
              type="color"
              value={custom ? form.accent : lastCustom}
              aria-label={t('forum.customAccent')}
              // Opening the picker already selects the own colour, even if it stays unchanged.
              onClick={() => {
                if (!custom) onChange({ ...form, accent: lastCustom });
              }}
              onChange={(event) => {
                const value = event.target.value.toLowerCase() as CommunityAccent;
                setLastCustom(value);
                onChange({ ...form, accent: value });
              }}
            />
            <Pipette size={16} aria-hidden="true" />
          </label>
        </div>
        {custom && (
          <p className="caption accent-custom-note">
            <span className="accent-custom-chip" {...accentProps(form.accent)} />
            {t('forum.customAccentHint', { value: form.accent.toUpperCase() })}
          </p>
        )}
      </fieldset>
      {picture}
      <ChannelIconPicker
        value={form.icon}
        accent={form.accent}
        onChange={(icon) => onChange({ ...form, icon })}
      />
    </>
  );
}

/** Temporary preview URL of a picked picture, released when it changes. */
function useObjectUrl(blob: Blob | null) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return url;
}

export function CreateChannelPage() {
  const { t, error, locale } = useI18n();
  const { session, loading } = useSession();
  const send = useForum();
  const toast = useToast();
  const router = useRouter();
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [form, setForm] = useState<ChannelForm>({
    name: '',
    description: '',
    rules: '',
    accent: 'violet',
    icon: 'clapperboard',
  });
  const [meta, setMeta] = useState<CommunityMeta>(emptyMeta);
  const [busy, setBusy] = useState(false);
  // A picture chosen before the community exists is uploaded right after it was created.
  const [picture, setPicture] = useState<Blob | null>(null);
  const [banner, setBanner] = useState<Blob | null>(null);
  const preview = useObjectUrl(picture);
  const bannerPreview = useObjectUrl(banner);
  // Started from a book page: about books and linked to that book.
  const bookParam = useSearchParams().get('book');
  const startBook = useQuery({
    queryKey: ['forum-prefill', 'book', bookParam],
    enabled: !!bookParam,
    queryFn: () => api<BookDetail>('/books/' + bookParam),
  });
  useEffect(() => {
    const book = startBook.data;
    if (!book) return;
    setMeta((current) =>
      current.references.length
        ? current
        : {
            ...current,
            focus: 'BOOKS',
            references: [
              {
                kind: 'book',
                book: {
                  id: book.id,
                  title:
                    book.translations[locale as keyof typeof book.translations]?.title ??
                    book.title,
                  authors: book.authors,
                  coverUrl: book.coverUrl,
                  year: book.firstPublishedYear,
                },
              },
            ],
          },
    );
  }, [startBook.data]);
  const suggested = form.name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const value = slugTouched ? slug : suggested;
  const dirty =
    !busy &&
    !!(
      form.name.trim() ||
      form.description.trim() ||
      form.rules.trim() ||
      meta.references.length ||
      meta.tags.length ||
      picture ||
      banner ||
      (slugTouched && slug)
    );
  useLeaveGuard(dirty);
  if (loading)
    return (
      <div className="container page">
        <div className="skeleton skeleton-block" />
      </div>
    );
  if (!session.user)
    return (
      <div className="container page narrow">
        <LoginPrompt
          title={t('forum.newChannel')}
          text={t('forum.loginToPost')}
          returnTo="/community/create"
        />
      </div>
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    void send<ForumChannelDetail>('/channels', 'POST', {
      slug: value,
      ...form,
      kind: meta.kind,
      focus: meta.focus,
      tags: meta.tags,
      language: meta.language,
      access: meta.access,
      references: meta.references.map(referenceInput),
      ...(meta.access === 'PASSWORD' ? { password: meta.password } : {}),
    })
      .then(async (channel) => {
        if (picture)
          await send('/channels/' + channel.slug + '/image', 'PUT', picture).catch(
            (failure: unknown) => toast(error(failure), 'error'),
          );
        if (banner)
          await send('/channels/' + channel.slug + '/banner', 'PUT', banner).catch(
            (failure: unknown) => toast(error(failure), 'error'),
          );
        toast(t('forum.channelCreated'));
        router.push('/community/c/' + channel.slug);
      })
      .catch((failure: unknown) => {
        toast(error(failure), 'error');
        setBusy(false);
      });
  };
  return (
    <div className="container page narrow">
      <FormBack href="/community/channels" label={t('form.backChannels')} dirty={dirty} />
      <header className="forum-hero is-compact">
        <div>
          <h1>{t('forum.newChannel')}</h1>
          <p>{t('forum.createIntro')}</p>
        </div>
      </header>
      <form className="panel forum-form" onSubmit={submit}>
        <ChannelFields
          form={form}
          onChange={setForm}
          picture={
            <>
              <ImageUpload
                kind="avatar"
                current={preview}
                label={t('forum.fieldImage')}
                hint={t('forum.pictureHint')}
                savedMessage={t('forum.imagePicked')}
                onUpload={async (blob) => setPicture(blob)}
                onRemove={async () => setPicture(null)}
              />
              <ImageUpload
                kind="banner"
                current={bannerPreview}
                label={t('forum.fieldBanner')}
                hint={t('forum.bannerHint')}
                savedMessage={t('forum.imagePicked')}
                onUpload={async (blob) => setBanner(blob)}
                onRemove={async () => setBanner(null)}
              />
            </>
          }
        />
        <div className="field">
          <label htmlFor="channel-slug">{t('forum.fieldSlug')}</label>
          <div className="slug-input">
            <span aria-hidden="true">c/</span>
            <input
              id="channel-slug"
              value={value}
              maxLength={24}
              required
              pattern="[a-z0-9][a-z0-9_]{2,23}"
              aria-describedby="slug-hint"
              onChange={(event) => {
                setSlugTouched(true);
                setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
              }}
            />
          </div>
          <p className="field-hint" id="slug-hint">
            {t('forum.slugHint')}
          </p>
        </div>
        <CommunityMetaFields value={meta} onChange={setMeta} canManage />
        <div className="button-row end">
          <FormCancel href="/community/channels" dirty={dirty} />
          <Button type="submit" disabled={busy || value.length < 3 || form.name.trim().length < 3}>
            {t('forum.create')}
          </Button>
        </div>
      </form>
    </div>
  );
}
