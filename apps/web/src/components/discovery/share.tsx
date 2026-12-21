'use client';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Check, Copy, Gift, Mail, Search, Send, Share2 } from 'lucide-react';
import { Button, Dialog } from '@taleshelf/ui';
import {
  SHARE_RECIPIENTS_MAX,
  type FriendItem,
  type ShareKind,
  type ShareResult,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n, type MessageKey } from '../../i18n';
import { Avatar } from '../shared/media/media';
import { useSession } from '../shell/providers';
import { useToast } from '../shared/feedback/toast';
import { BrandIcon, brands, type BrandId } from '../shell/brand-icons';

/** Copy the link, open the system share sheet or a messenger, or send it to friends in Taleshelf. */
export function ShareButton({
  kind,
  target,
  title,
  path,
  compact = false,
}: {
  kind: ShareKind;
  /** Title id, community slug or username. */
  target: string;
  title: string;
  /** App path of the shared page, e.g. /media/<id>. */
  path: string;
  /** Icon-only button. */
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const label = t(('share.kind.' + kind) as MessageKey);
  return (
    <>
      <Button
        variant="secondary"
        size={compact ? 'icon' : 'sm'}
        className="share-button"
        aria-label={compact ? t('send.button') + ': ' + title : undefined}
        title={compact ? t('send.button') : undefined}
        onClick={() => setOpen(true)}
      >
        <Share2 size={compact ? 17 : 15} />
        {!compact && t('send.button')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('send.title', { kind: label })}
        description={title}
        closeLabel={t('common.close')}
      >
        {open && <ShareBody kind={kind} target={target} title={title} path={path} />}
      </Dialog>
    </>
  );
}

function ShareBody({
  kind,
  target,
  title,
  path,
}: {
  kind: ShareKind;
  target: string;
  title: string;
  path: string;
}) {
  const { t } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const url = typeof window !== 'undefined' ? window.location.origin + path : path;
  const text = t(('send.text.' + kind) as MessageKey, { title });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast(t('send.copied'));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* Clipboard denied: the field stays selectable. */
    }
  };
  // Discord has no share link: the message is copied for pasting into any chat.
  const copyFor = async (id: BrandId) => {
    try {
      await navigator.clipboard.writeText(text + ' ' + url);
      toast(t('send.pasteIn', { app: brands[id].name }));
    } catch {
      toast(t('send.copyFailed'), 'error');
    }
  };
  const native = typeof navigator !== 'undefined' && 'share' in navigator;
  const encoded = encodeURIComponent(url);
  const message = encodeURIComponent(text);
  // Official share links; nothing is loaded from these services before a click.
  const intents: [BrandId, string][] = [
    ['whatsapp', 'https://wa.me/?text=' + message + '%20' + encoded],
    ['telegram', 'https://t.me/share/url?url=' + encoded + '&text=' + message],
    ['bluesky', 'https://bsky.app/intent/compose?text=' + message + '%20' + encoded],
    ['x', 'https://x.com/intent/post?text=' + message + '&url=' + encoded],
    [
      'reddit',
      'https://www.reddit.com/submit?url=' + encoded + '&title=' + encodeURIComponent(title),
    ],
  ];
  return (
    <div className="share-body">
      <section className="share-block" aria-labelledby="send-link-title">
        <h3 id="send-link-title">{t('send.link')}</h3>
        <div className="feed-url">
          <input
            type="text"
            readOnly
            value={url}
            aria-label={t('send.linkLabel')}
            onFocus={(event) => event.target.select()}
          />
          <Button variant="secondary" size="sm" onClick={() => void copy()}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {t('send.copy')}
          </Button>
        </div>
        <div className="share-apps">
          {native && (
            <button
              type="button"
              className="share-app"
              onClick={() => void navigator.share({ title, text, url }).catch(() => undefined)}
            >
              <span className="share-app-icon" aria-hidden="true">
                <Share2 size={18} />
              </span>
              {t('send.more')}
            </button>
          )}
          {intents.slice(0, 2).map(([id, href]) => (
            <a key={id} className="share-app" href={href} target="_blank" rel="noopener noreferrer">
              <span className={'share-app-icon is-' + id} aria-hidden="true">
                <BrandIcon id={id} />
              </span>
              {brands[id].name}
            </a>
          ))}
          <button
            type="button"
            className="share-app"
            title={t('send.discordHint')}
            onClick={() => void copyFor('discord')}
          >
            <span className="share-app-icon is-discord" aria-hidden="true">
              <BrandIcon id="discord" />
            </span>
            Discord
          </button>
          {intents.slice(2).map(([id, href]) => (
            <a key={id} className="share-app" href={href} target="_blank" rel="noopener noreferrer">
              <span className={'share-app-icon is-' + id} aria-hidden="true">
                <BrandIcon id={id} />
              </span>
              {brands[id].name}
            </a>
          ))}
          <a
            className="share-app"
            href={
              'mailto:?subject=' +
              encodeURIComponent(title) +
              '&body=' +
              message +
              '%0A%0A' +
              encoded
            }
          >
            <span className="share-app-icon" aria-hidden="true">
              <Mail size={18} />
            </span>
            {t('send.mail')}
          </a>
        </div>
      </section>
      {session.user ? (
        <FriendSend kind={kind} target={target} />
      ) : (
        <p className="caption">{t('send.loginHint')}</p>
      )}
    </div>
  );
}

function FriendSend({ kind, target }: { kind: ShareKind; target: string }) {
  const { t, tp, error } = useI18n();
  const { session } = useSession();
  const toast = useToast();
  const friends = useQuery({
    queryKey: ['friends', session.user?.id ?? null],
    queryFn: () => api<{ items: FriendItem[] }>('/me/friends'),
    select: (data) =>
      data.items
        .filter((item) => item.state === 'FRIENDS')
        .map((item) => item.user)
        // A profile is not sent to its own owner.
        .filter((user) => kind !== 'user' || user.username !== target),
  });
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [note, setNote] = useState('');
  // Titles only: also add it to the friends' "Recommended by friends" list.
  const [recommend, setRecommend] = useState(false);
  const [busy, setBusy] = useState(false);
  const term = search.trim().toLocaleLowerCase();
  const visible = useMemo(
    () =>
      (friends.data ?? []).filter(
        (friend) =>
          !term ||
          friend.displayName.toLocaleLowerCase().includes(term) ||
          friend.username.includes(term),
      ),
    [friends.data, term],
  );
  const toggle = (username: string) =>
    setChosen((current) =>
      current.includes(username)
        ? current.filter((item) => item !== username)
        : current.length < SHARE_RECIPIENTS_MAX
          ? [...current, username]
          : current,
    );
  const send = async () => {
    setBusy(true);
    try {
      const result = await api<ShareResult>(
        '/share',
        {
          method: 'POST',
          body: JSON.stringify({
            kind,
            target,
            recipients: chosen,
            message: note,
            ...(kind === 'media' ? { recommend } : {}),
          }),
        },
        session.csrfToken,
      );
      toast(
        tp(recommend && kind === 'media' ? 'send.recommended' : 'send.sent', result.sent) +
          (result.skipped ? ' · ' + tp('send.skipped', result.skipped) : ''),
        result.sent ? 'success' : 'error',
      );
      if (result.sent) {
        setChosen([]);
        setNote('');
      }
    } catch (failure) {
      toast(error(failure), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="share-block" aria-labelledby="send-friends-title">
      <h3 id="send-friends-title">
        <Send size={16} aria-hidden="true" /> {t('send.friends')}
      </h3>
      {!friends.data ? (
        <div className="skeleton skeleton-line" />
      ) : !friends.data.length ? (
        <p className="muted small">{t('send.noFriends')}</p>
      ) : (
        <>
          {friends.data.length > 6 && (
            <label className="forum-search">
              <Search size={15} aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t('send.search')}
                aria-label={t('send.search')}
              />
            </label>
          )}
          <ul className="send-friends" aria-label={t('send.friends')}>
            {visible.map((friend) => {
              const on = chosen.includes(friend.username);
              return (
                <li key={friend.username}>
                  <label className={'send-friend' + (on ? ' is-on' : '')}>
                    <input type="checkbox" checked={on} onChange={() => toggle(friend.username)} />
                    <Avatar name={friend.displayName} src={friend.avatarUrl} size="sm" />
                    <span>
                      <strong>{friend.displayName}</strong>
                      <small>@{friend.username}</small>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <label className="field">
            <span className="field-label">
              {t('send.note')} <span className="muted">({t('forum.optional')})</span>
            </span>
            <textarea
              value={note}
              rows={2}
              maxLength={300}
              placeholder={t('send.notePlaceholder')}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          {kind === 'media' && (
            <label className={'send-recommend' + (recommend ? ' is-on' : '')}>
              <input
                type="checkbox"
                checked={recommend}
                onChange={(event) => setRecommend(event.target.checked)}
              />
              <Gift size={16} aria-hidden="true" />
              <span>
                <strong>{t('send.recommend')}</strong>
                <small>{t('send.recommendHint')}</small>
              </span>
            </label>
          )}
          <div className="button-row end">
            <Button disabled={busy || !chosen.length} onClick={() => void send()}>
              <Send size={15} />{' '}
              {chosen.length
                ? tp(
                    recommend && kind === 'media' ? 'send.recommendTo' : 'send.sendTo',
                    chosen.length,
                  )
                : t('send.choose')}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
