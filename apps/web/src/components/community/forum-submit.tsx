'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { BarChart3, Plus, Users, X } from 'lucide-react';
import { Button, Select } from '@taleshelf/ui';
import {
  FORUM_POLL_OPTIONS_MAX,
  FORUM_REFERENCES_MAX,
  postFlairs,
  type ForumPostDetail,
  type ForumReference,
  type BookDetail,
  type MediaDetail,
  type PostFlair,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { FormBack, FormCancel, useLeaveGuard } from '../shared/forms/form-exit';
import { EmptyState, LoginPrompt } from '../shared/feedback/states';
import {
  FlairChip,
  ForumComposer,
  ReferencePicker,
  referenceInput,
  threadHref,
  useForum,
} from './forum-shared';
import { useChannels } from './forum-queries';

export function SubmitPage() {
  const { t, error, locale } = useI18n();
  const { session, loading } = useSession();
  const params = useSearchParams();
  const router = useRouter();
  const send = useForum();
  const toast = useToast();
  const mine = useChannels('joined', '', !!session.user);
  const popular = useChannels('popular');
  const [community, setCommunity] = useState(params.get('c') ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [flair, setFlair] = useState<PostFlair>('DISCUSSION');
  const [spoiler, setSpoiler] = useState(false);
  const [references, setReferences] = useState<ForumReference[]>([]);
  const [poll, setPoll] = useState<{ options: string[]; days: 1 | 3 | 7 | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const mediaParam = params.get('media');
  const bookParam = params.get('book');
  const personParam = params.get('person');
  // A discussion started from a title, book or person page is linked to it from the start.
  const prefill = useQuery({
    queryKey: ['forum-prefill', mediaParam, bookParam, personParam],
    enabled: !!(mediaParam || bookParam || personParam),
    queryFn: async (): Promise<ForumReference | null> => {
      if (bookParam) {
        const book = await api<BookDetail>('/books/' + bookParam);
        return {
          kind: 'book',
          book: {
            id: book.id,
            title: book.translations[locale as keyof typeof book.translations]?.title ?? book.title,
            authors: book.authors,
            coverUrl: book.coverUrl,
            year: book.firstPublishedYear,
          },
        };
      }
      if (mediaParam) {
        const media = await api<MediaDetail>('/catalog/' + mediaParam);
        return {
          kind: 'media',
          media: {
            id: media.id,
            type: media.type,
            title: media.title,
            posterPath: media.posterPath,
            releaseDate: media.releaseDate,
          },
          until: null,
        };
      }
      const person = await api<{ id: number; name: string; profilePath: string | null }>(
        '/people/' + personParam + '/preview',
      );
      return {
        kind: 'person',
        person: { id: String(person.id), name: person.name, profilePath: person.profilePath },
      };
    },
  });
  useEffect(() => {
    if (prefill.data) setReferences((list) => (list.length ? list : [prefill.data!]));
  }, [prefill.data]);
  // Where "back" and "cancel" lead: the community, title or person the post was started from.
  const origin = params.get('c');
  const exitHref = origin
    ? '/community/c/' + origin
    : mediaParam
      ? '/media/' + mediaParam
      : bookParam
        ? '/books/' + bookParam
        : personParam
          ? '/person/' + personParam
          : '/community';
  const exitLabel = origin
    ? 'c/' + origin
    : mediaParam
      ? t('form.backTitle')
      : bookParam
        ? t('form.backBook')
        : personParam
          ? t('form.backPerson')
          : t('form.backCommunity');
  const dirty =
    !busy &&
    !!(
      title.trim() ||
      body.trim() ||
      poll ||
      spoiler ||
      references.length > (prefill.data ? 1 : 0)
    );
  useLeaveGuard(dirty);
  const options = useMemo(() => {
    const seen = new Set<string>();
    return [...(mine.data?.items ?? []), ...(popular.data?.items ?? [])]
      .filter((item) => !seen.has(item.slug) && seen.add(item.slug))
      .map((item) => ({ value: item.slug, label: 'c/' + item.slug }));
  }, [mine.data, popular.data]);
  // Default: the first own community, otherwise the official "General" community.
  useEffect(() => {
    if (community || !popular.data || (session.user && !mine.data)) return;
    const fallback = options.some((item) => item.value === 'general')
      ? 'general'
      : options[0]?.value;
    const first = mine.data?.items[0]?.slug ?? fallback;
    if (first) setCommunity(first);
  }, [community, options, mine.data, popular.data, session.user]);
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
          title={t('forum.newPost')}
          text={t('forum.loginToPost')}
          returnTo={'/community/submit' + (params.toString() ? '?' + params : '')}
        />
      </div>
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    void send<ForumPostDetail>('/posts', 'POST', {
      community,
      title,
      body,
      flair,
      spoiler,
      references: references.map(referenceInput),
      ...(poll
        ? { poll: { options: poll.options.map((item) => item.trim()), days: poll.days } }
        : {}),
    })
      .then((post) => {
        toast(t('forum.posted'));
        router.push(threadHref(post));
      })
      .catch((failure: unknown) => {
        toast(error(failure), 'error');
        setBusy(false);
      });
  };
  return (
    <div className="container page narrow">
      <FormBack href={exitHref} label={exitLabel} dirty={dirty} />
      <header className="forum-hero is-compact">
        <div>
          <h1>{t('forum.newPost')}</h1>
          <p>{t('forum.submitIntro')}</p>
        </div>
      </header>
      {popular.data && !options.length ? (
        <EmptyState icon={Users} title={t('forum.emptyChannels')}>
          <Button asChild>
            <Link href="/community/create">{t('forum.newChannel')}</Link>
          </Button>
        </EmptyState>
      ) : (
        <form className="panel forum-form" onSubmit={submit}>
          <div className="field">
            <span className="field-label">{t('forum.fieldCommunity')}</span>
            <Select
              label={t('forum.fieldCommunity')}
              value={community}
              onValueChange={setCommunity}
              placeholder={t('forum.chooseCommunity')}
              options={
                community && !options.some((option) => option.value === community)
                  ? [{ value: community, label: 'c/' + community }, ...options]
                  : options
              }
            />
          </div>
          <div className="field">
            <label htmlFor="post-title">{t('forum.fieldTitle')}</label>
            <input
              id="post-title"
              value={title}
              required
              minLength={3}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
            />
            <p className="field-hint counter">{title.length}/200</p>
          </div>
          <fieldset className="field">
            <legend className="field-label">{t('forum.fieldFlair')}</legend>
            <div className="flair-picker">
              {postFlairs.map((item) => (
                <label key={item} className={'flair-option' + (flair === item ? ' is-on' : '')}>
                  <input
                    type="radio"
                    name="flair"
                    value={item}
                    checked={flair === item}
                    onChange={() => setFlair(item)}
                  />
                  <FlairChip flair={item} />
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <span className="field-label">
              {t('forum.fieldBody')} <span className="muted">({t('forum.optional')})</span>
            </span>
            <ForumComposer
              value={body}
              onChange={setBody}
              placeholder={t('forum.commentPlaceholder')}
              max={20000}
              rows={10}
              label={t('forum.fieldBody')}
            />
          </div>
          <div className="field">
            <span className="field-label">{t('forum.fieldReferences')}</span>
            <ReferencePicker
              value={references}
              onChange={setReferences}
              max={FORUM_REFERENCES_MAX}
              spoilerMarks
            />
            <p className="field-hint">{t('forum.referencesHint')}</p>
          </div>
          <PollEditor value={poll} onChange={setPoll} />
          <label className="switch-row">
            <span>{t('forum.fieldSpoiler')}</span>
            <input
              role="switch"
              type="checkbox"
              checked={spoiler}
              onChange={(event) => setSpoiler(event.target.checked)}
            />
            <span className="switch-track" aria-hidden="true" />
          </label>
          <div className="button-row end">
            <FormCancel href={exitHref} dirty={dirty} />
            <Button
              type="submit"
              disabled={
                busy ||
                !community ||
                title.trim().length < 3 ||
                (!!poll && poll.options.filter((item) => item.trim()).length < poll.options.length)
              }
            >
              {busy ? t('forum.publishing') : t('forum.publish')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

type PollDraft = { options: string[]; days: 1 | 3 | 7 | null };
function PollEditor({
  value,
  onChange,
}: {
  value: PollDraft | null;
  onChange: (value: PollDraft | null) => void;
}) {
  const { t, tp } = useI18n();
  if (!value)
    return (
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onChange({ options: ['', ''], days: null })}
        >
          <BarChart3 size={15} /> {t('forum.addPoll')}
        </Button>
      </div>
    );
  const set = (index: number, text: string) =>
    onChange({
      ...value,
      options: value.options.map((item, position) => (position === index ? text : item)),
    });
  return (
    <fieldset className="field poll-editor">
      <legend className="field-label">{t('forum.poll')}</legend>
      <ol>
        {value.options.map((option, index) => (
          <li key={index}>
            <input
              value={option}
              maxLength={80}
              required
              placeholder={t('forum.pollOption', { n: index + 1 })}
              aria-label={t('forum.pollOption', { n: index + 1 })}
              onChange={(event) => set(index, event.target.value)}
            />
            {value.options.length > 2 && (
              <button
                type="button"
                className="icon-button small"
                aria-label={t('forum.removeOption')}
                onClick={() =>
                  onChange({
                    ...value,
                    options: value.options.filter((_, position) => position !== index),
                  })
                }
              >
                <X size={15} />
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="poll-editor-row">
        {value.options.length < FORUM_POLL_OPTIONS_MAX && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...value, options: [...value.options, ''] })}
          >
            <Plus size={15} /> {t('forum.addOption')}
          </Button>
        )}
        <label className="poll-duration">
          <span>{t('forum.pollDuration')}</span>
          <Select
            label={t('forum.pollDuration')}
            value={String(value.days ?? 0)}
            onValueChange={(next) =>
              onChange({ ...value, days: next === '0' ? null : (Number(next) as 1 | 3 | 7) })
            }
            options={[
              { value: '0', label: t('forum.pollForever') },
              ...[1, 3, 7].map((days) => ({
                value: String(days),
                label: tp('forum.pollDays', days),
              })),
            ]}
          />
        </label>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          {t('forum.removePoll')}
        </Button>
      </div>
      <p className="field-hint">{t('forum.pollHint')}</p>
    </fieldset>
  );
}
