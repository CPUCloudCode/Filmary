'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Ban,
  CornerDownRight,
  Eye,
  EyeOff,
  Flag,
  ListOrdered,
  Lock,
  MessageSquare,
  MessagesSquare,
  MinusSquare,
  MoreHorizontal,
  Pencil,
  Pin,
  PlusSquare,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button, Dialog, Menu, MenuContent, MenuItem, MenuTrigger } from '@taleshelf/ui';
import {
  episodeCode,
  FORUM_REFERENCES_MAX,
  postFlairs,
  type ForumComment,
  type ForumCommentPage,
  type ForumCommentSort,
  type ForumPostDetail,
  type ForumReference,
  type PostFlair,
} from '@taleshelf/contracts';
import { api, ApiError } from '@taleshelf/ui/api';
import { loginHref } from '../../lib/hooks';
import { useI18n } from '../../i18n';
import { useSession } from '../shell/providers';
import { Markdown } from '../shared/media/markdown';
import { ChannelAvatar } from './channel-avatar';
import { useToast } from '../shared/feedback/toast';
import { EmptyState, ErrorState } from '../shared/feedback/states';
import {
  FlairChip,
  ForumComposer,
  PollView,
  ReferenceChips,
  ReferencePicker,
  SaveButton,
  ShareButton,
  PostAuthor,
  UserLink,
  VoteControl,
  referenceInput,
  threadHref,
  useForum,
} from './forum-shared';
import { ChannelAbout } from './forum-channel';
import { useChannel } from './forum-queries';
import { BanDialog } from './community-extras';
import { ReportDialog as SharedReportDialog } from '../support/report-dialog';
import {
  CommentSpoilerField,
  SpoilerGateNotice,
  SpoilerMarkChip,
  useRevealed,
  type CommentSpoiler,
} from '../reviews/spoiler-gate';
import { accentProps } from '../../lib/community-accent';

/** Replies deeper than this (relative to the shown root) continue on their own view. */
const VIEW_DEPTH = 8;

/** Series of a thread a comment may name a later spoiler episode for. */
function threadSeries(post: ForumPostDetail) {
  return post.references.flatMap((item) =>
    item.kind === 'media' && item.media.type === 'TV'
      ? [{ id: item.media.id, title: item.media.title, after: item.until ?? null }]
      : [],
  );
}

/* ---------- small dialogs ---------- */

export function ReportDialog({
  open,
  onOpenChange,
  path,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  path: string;
}) {
  const send = useForum();
  return (
    <SharedReportDialog
      open={open}
      onOpenChange={onOpenChange}
      target="content"
      maxLength={500}
      send={(reason) => send(path + '/report', 'POST', { reason })}
    />
  );
}
function ConfirmDialog({
  open,
  onOpenChange,
  title,
  text,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: string;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={text} size="sm">
      <div className="button-row end">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            onOpenChange(false);
            onConfirm();
          }}
        >
          {t('forum.delete')}
        </Button>
      </div>
    </Dialog>
  );
}

/* ---------- post ---------- */

function PostEditor({ post, onDone }: { post: ForumPostDetail; onDone: () => void }) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const [body, setBody] = useState(post.body);
  const [flair, setFlair] = useState<PostFlair>(post.flair);
  const [spoiler, setSpoiler] = useState(post.spoiler);
  const [references, setReferences] = useState<ForumReference[]>(post.references);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="forum-form post-editor"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void send('/posts/' + post.id, 'PATCH', {
          body,
          flair,
          spoiler,
          references: references.map(referenceInput),
        })
          .then(onDone)
          .catch((failure: unknown) => toast(error(failure), 'error'))
          .finally(() => setBusy(false));
      }}
    >
      <div className="flair-picker">
        {postFlairs.map((item) => (
          <label key={item} className={'flair-option' + (flair === item ? ' is-on' : '')}>
            <input
              type="radio"
              name="edit-flair"
              checked={flair === item}
              onChange={() => setFlair(item)}
            />
            <FlairChip flair={item} />
          </label>
        ))}
      </div>
      <ForumComposer
        value={body}
        onChange={setBody}
        placeholder={t('forum.commentPlaceholder')}
        max={20000}
        rows={8}
        autoFocus
      />
      <ReferencePicker
        value={references}
        onChange={setReferences}
        max={FORUM_REFERENCES_MAX}
        spoilerMarks
      />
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
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

function PostView({ post }: { post: ForumPostDetail }) {
  const { t, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [reveal, setReveal] = useState(!post.spoiler);
  const [reporting, setReporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [banning, setBanning] = useState(false);
  const own = !!session.user && post.author?.username === session.user.username;
  const [, unlock] = useRevealed('post:' + post.id);
  const withheld = post.withheld.length > 0;
  const marks = post.references.flatMap((item) =>
    item.kind === 'media' && item.until ? [item.until] : [],
  );
  const moderate = (action: string) =>
    void send('/posts/' + post.id + '/moderation', 'POST', { action }).catch((failure: unknown) =>
      toast(error(failure), 'error'),
    );
  const visible = post.state === 'VISIBLE';
  return (
    <article className="panel thread-post" {...accentProps(post.community.accent)}>
      <VoteControl
        vertical
        score={post.score}
        myVote={post.myVote}
        disabled={!session.user || own || !visible}
        vote={(value) => send<{ score: number }>('/posts/' + post.id + '/vote', 'PUT', { value })}
      />
      <div className="thread-post-body">
        <div className="post-meta">
          <Link href={'/community/c/' + post.community.slug} className="post-channel">
            <ChannelAvatar channel={post.community} size="sm" />
            c/{post.community.slug}
          </Link>
          <PostAuthor post={post} />
          <time dateTime={post.createdAt}>{f.relative(post.createdAt)}</time>
          {post.editedAt && <span className="muted">· {t('forum.edited')}</span>}
          {post.pinned && (
            <span className="post-badge is-pinned">
              <Pin size={12} aria-hidden="true" /> {t('forum.pinned')}
            </span>
          )}
          {post.locked && (
            <span className="post-badge">
              <Lock size={12} aria-hidden="true" /> {t('forum.locked')}
            </span>
          )}
        </div>
        <h1 className="thread-title">
          {withheld
            ? t('spoiler.hiddenTitle', { code: episodeCode(post.withheld[0]!.until) })
            : post.title}
        </h1>
        <div className="post-tags">
          {post.listId ? (
            <Link href={'/lists/' + post.listId} className="text-link">
              <ListOrdered size={14} aria-hidden="true" /> {t('plist.openList')}
            </Link>
          ) : (
            <FlairChip flair={post.flair} />
          )}
          {marks[0] && <SpoilerMarkChip mark={marks[0]} />}
          {post.spoiler && <span className="flair flair-spoiler">{t('forum.spoiler')}</span>}
        </div>
        {!visible ? (
          <p className="thread-gone">
            {post.state === 'REMOVED' ? t('forum.removed') : t('forum.postDeleted')}
          </p>
        ) : withheld ? (
          <>
            <ReferenceChips items={post.references} large />
            <SpoilerGateNotice gates={post.withheld} onReveal={unlock} />
          </>
        ) : editing ? (
          <PostEditor post={post} onDone={() => setEditing(false)} />
        ) : (
          <>
            <ReferenceChips items={post.references} large />
            {post.poll && <PollView postId={post.id} poll={post.poll} />}
            {post.body &&
              (reveal ? (
                <Markdown text={post.body} className="thread-text" />
              ) : (
                <button type="button" className="spoiler-gate" onClick={() => setReveal(true)}>
                  <Eye size={16} aria-hidden="true" /> {t('forum.spoilerShow')}
                </button>
              ))}
          </>
        )}
        <div className="post-actions">
          <a href="#comments" className="forum-action">
            <MessageSquare size={15} aria-hidden="true" />
            {post.commentCount}
          </a>
          <ShareButton href={threadHref(post)} />
          {session.user && visible && <SaveButton post={post} />}
          {post.canEdit && !editing && (
            <button type="button" className="forum-action" onClick={() => setEditing(true)}>
              <Pencil size={15} aria-hidden="true" /> {t('forum.edit')}
            </button>
          )}
          {own && visible && !post.listId && (
            <button
              type="button"
              className="forum-action is-danger"
              onClick={() => setDeleting(true)}
            >
              <Trash2 size={15} aria-hidden="true" /> {t('forum.delete')}
            </button>
          )}
          {session.user && !own && visible && (
            <button type="button" className="forum-action" onClick={() => setReporting(true)}>
              <Flag size={15} aria-hidden="true" /> {t('forum.report')}
            </button>
          )}
          {post.canModerate && (
            <Menu>
              <MenuTrigger className="forum-action is-mod" aria-label={t('forum.moderators')}>
                <ShieldCheck size={15} aria-hidden="true" /> {t('forum.moderators')}
              </MenuTrigger>
              <MenuContent>
                <MenuItem onSelect={() => moderate(post.pinned ? 'unpin' : 'pin')}>
                  {t(post.pinned ? 'forum.modUnpin' : 'forum.modPin')}
                </MenuItem>
                <MenuItem onSelect={() => moderate(post.locked ? 'unlock' : 'lock')}>
                  {t(post.locked ? 'forum.modUnlock' : 'forum.modLock')}
                </MenuItem>
                <MenuItem
                  onSelect={() => moderate(post.state === 'REMOVED' ? 'restore' : 'remove')}
                >
                  {t(post.state === 'REMOVED' ? 'forum.modRestore' : 'forum.modRemove')}
                </MenuItem>
                {post.author && !own && (
                  <MenuItem onSelect={() => setBanning(true)}>{t('cm.banAuthor')}</MenuItem>
                )}
              </MenuContent>
            </Menu>
          )}
        </div>
      </div>
      <ReportDialog open={reporting} onOpenChange={setReporting} path={'/posts/' + post.id} />
      {post.canModerate && post.author && (
        <BanDialog
          slug={post.community.slug}
          user={post.author}
          open={banning}
          onOpenChange={setBanning}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('forum.deleteConfirm')}
        text={t('forum.deleteText')}
        onConfirm={() =>
          void send('/posts/' + post.id, 'DELETE')
            .then(() => router.push('/community/c/' + post.community.slug))
            .catch((failure: unknown) => toast(error(failure), 'error'))
        }
      />
    </article>
  );
}

/* ---------- comments ---------- */

type Node = ForumComment & { children: Node[]; descendants: number };
function buildTree(items: ForumComment[]) {
  const byId = new Map<string, Node>();
  for (const item of items) byId.set(item.id, { ...item, children: [], descendants: 0 });
  const roots: Node[] = [];
  // Items arrive in display order (parents before replies), so siblings keep that order.
  for (const item of items) {
    const node = byId.get(item.id)!;
    const parent = item.parentId ? byId.get(item.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const count = (node: Node): number =>
    (node.descendants = node.children.reduce((sum, child) => sum + 1 + count(child), 0));
  roots.forEach(count);
  return { roots, byId };
}

function CommentForm({
  post,
  parentId,
  autoFocus,
  onDone,
  placeholder,
}: {
  post: ForumPostDetail;
  parentId?: string;
  autoFocus?: boolean;
  onDone?: () => void;
  placeholder: string;
}) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const [body, setBody] = useState('');
  const [spoiler, setSpoiler] = useState<CommentSpoiler | null>(null);
  const [busy, setBusy] = useState(false);
  const postId = post.id;
  return (
    <form
      className="comment-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!body.trim()) return;
        setBusy(true);
        void send<ForumComment>('/posts/' + postId + '/comments', 'POST', {
          body,
          ...(parentId ? { parentId } : {}),
          ...(spoiler ? { spoiler } : {}),
        })
          .then(() => {
            setBody('');
            setSpoiler(null);
            toast(t('forum.commentPosted'));
            onDone?.();
          })
          .catch((failure: unknown) => toast(error(failure), 'error'))
          .finally(() => setBusy(false));
      }}
    >
      <ForumComposer
        value={body}
        onChange={setBody}
        placeholder={placeholder}
        max={10000}
        rows={parentId ? 3 : 4}
        autoFocus={autoFocus}
      />
      <CommentSpoilerField
        series={threadSeries(post)}
        value={spoiler}
        onChange={setSpoiler}
        disabled={busy}
      />
      <div className="button-row end">
        {onDone && (
          <Button type="button" variant="ghost" size="sm" onClick={onDone}>
            {t('common.cancel')}
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy || !body.trim()}>
          {parentId ? t('forum.reply') : t('forum.commentSend')}
        </Button>
      </div>
    </form>
  );
}

function CommentEditor({
  comment,
  post,
  onDone,
}: {
  comment: ForumComment;
  post: ForumPostDetail;
  onDone: () => void;
}) {
  const { t, error } = useI18n();
  const send = useForum();
  const toast = useToast();
  const [body, setBody] = useState(comment.body);
  const [spoiler, setSpoiler] = useState<CommentSpoiler | null>(
    comment.spoilerMark
      ? { mediaId: comment.spoilerMark.media.id, until: comment.spoilerMark.until }
      : null,
  );
  return (
    <form
      className="comment-form"
      onSubmit={(event) => {
        event.preventDefault();
        void send('/comments/' + comment.id, 'PATCH', { body, spoiler })
          .then(onDone)
          .catch((failure: unknown) => toast(error(failure), 'error'));
      }}
    >
      <ForumComposer
        value={body}
        onChange={setBody}
        placeholder={t('forum.replyPlaceholder')}
        max={10000}
        rows={3}
        autoFocus
      />
      <CommentSpoilerField series={threadSeries(post)} value={spoiler} onChange={setSpoiler} />
      <div className="button-row end">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!body.trim()}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}

type ThreadContext = {
  post: ForumPostDetail;
  focus: string | null;
  base: string;
  /** Shows a comment withheld for its episode mark (for this tab). */
  reveal: (id: string) => void;
};
function CommentNode({
  node,
  level,
  context,
}: {
  node: Node;
  level: number;
  context: ThreadContext;
}) {
  const { t, tp, f, error } = useI18n();
  const { session } = useSession();
  const send = useForum();
  const toast = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [replying, setReplying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [banning, setBanning] = useState(false);
  const { post, focus, base } = context;
  const visible = node.state === 'VISIBLE';
  const withheld = visible && node.withheld;
  const own = !!session.user && node.author?.username === session.user.username;
  const anchor = 'comment-' + node.id;
  const placeholder =
    node.state === 'REMOVED'
      ? t('forum.removed')
      : node.state === 'DELETED'
        ? t('forum.deleted')
        : t('forum.hidden');
  return (
    <li
      id={anchor}
      className={
        'comment' +
        (collapsed ? ' is-collapsed' : '') +
        (focus === node.id ? ' is-focus' : '') +
        (visible ? '' : ' is-gone')
      }
    >
      <button
        type="button"
        className="comment-rail"
        aria-label={collapsed ? t('forum.expand') : t('forum.collapse')}
        aria-expanded={!collapsed}
        onClick={() => setCollapsed((value) => !value)}
      />
      <div className="comment-main">
        <div className="comment-head">
          <button
            type="button"
            className="comment-toggle"
            aria-label={collapsed ? t('forum.expand') : t('forum.collapse')}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <PlusSquare size={14} /> : <MinusSquare size={14} />}
          </button>
          {visible && <UserLink user={node.author} />}
          {node.byPoster && <span className="op-badge">{t('forum.op')}</span>}
          <a href={'#' + anchor} className="comment-time">
            <time dateTime={node.createdAt}>{f.relative(node.createdAt)}</time>
          </a>
          {node.editedAt && <span className="muted small">· {t('forum.edited')}</span>}
          {visible && node.spoilerMark && <SpoilerMarkChip mark={node.spoilerMark.until} />}
          {collapsed && node.descendants > 0 && (
            <span className="muted small">· {tp('forum.hiddenReplies', node.descendants)}</span>
          )}
        </div>
        {!collapsed && (
          <>
            {editing ? (
              <CommentEditor comment={node} post={post} onDone={() => setEditing(false)} />
            ) : withheld ? (
              <div className="comment-withheld">
                <SpoilerGateNotice
                  gates={[withheld]}
                  compact
                  onReveal={() => context.reveal(node.id)}
                />
              </div>
            ) : visible ? (
              <Markdown text={node.body} className="comment-text" />
            ) : (
              <p className="comment-gone">{placeholder}</p>
            )}
            {visible && !editing && (
              <div className="comment-actions">
                <VoteControl
                  score={node.score}
                  myVote={node.myVote}
                  disabled={!session.user || own}
                  vote={(value) =>
                    send<{ score: number }>('/comments/' + node.id + '/vote', 'PUT', { value })
                  }
                />
                {post.canReply && (
                  <button
                    type="button"
                    className="forum-action"
                    onClick={() => setReplying((value) => !value)}
                  >
                    <CornerDownRight size={15} aria-hidden="true" /> {t('forum.reply')}
                  </button>
                )}
                <ShareButton href={base + '?comment=' + node.id} label={false} />
                {(own || (session.user && !own) || post.canModerate) && (
                  <Menu>
                    <MenuTrigger className="forum-action" aria-label={t('forum.more')}>
                      <MoreHorizontal size={16} />
                    </MenuTrigger>
                    <MenuContent>
                      {node.canEdit && (
                        <MenuItem onSelect={() => setEditing(true)}>
                          <Pencil size={15} aria-hidden="true" /> {t('forum.edit')}
                        </MenuItem>
                      )}
                      {own && (
                        <MenuItem className="menu-item-danger" onSelect={() => setDeleting(true)}>
                          <Trash2 size={15} aria-hidden="true" /> {t('forum.delete')}
                        </MenuItem>
                      )}
                      {!own && session.user && (
                        <MenuItem className="menu-item-danger" onSelect={() => setReporting(true)}>
                          <Flag size={15} aria-hidden="true" /> {t('forum.report')}
                        </MenuItem>
                      )}
                      {post.canModerate && (
                        <MenuItem
                          onSelect={() =>
                            void send('/comments/' + node.id + '/moderation', 'POST', {
                              action: 'remove',
                            }).catch((failure: unknown) => toast(error(failure), 'error'))
                          }
                        >
                          <EyeOff size={15} aria-hidden="true" /> {t('forum.modRemove')}
                        </MenuItem>
                      )}
                      {post.canModerate && node.author && !own && (
                        <MenuItem onSelect={() => setBanning(true)}>
                          <Ban size={15} aria-hidden="true" /> {t('cm.banAuthor')}
                        </MenuItem>
                      )}
                    </MenuContent>
                  </Menu>
                )}
              </div>
            )}
            {!visible && node.state === 'REMOVED' && post.canModerate && (
              <div className="comment-actions">
                <button
                  type="button"
                  className="forum-action is-mod"
                  onClick={() =>
                    void send('/comments/' + node.id + '/moderation', 'POST', {
                      action: 'restore',
                    }).catch((failure: unknown) => toast(error(failure), 'error'))
                  }
                >
                  <ShieldCheck size={15} aria-hidden="true" /> {t('forum.modRestore')}
                </button>
              </div>
            )}
            {replying && (
              <CommentForm
                post={post}
                parentId={node.id}
                autoFocus
                placeholder={t('forum.replyPlaceholder')}
                onDone={() => setReplying(false)}
              />
            )}
            {node.children.length > 0 &&
              (level + 1 >= VIEW_DEPTH ? (
                <Link href={base + '?thread=' + node.id} className="continue-thread" scroll>
                  <CornerDownRight size={15} aria-hidden="true" /> {t('forum.continueThread')} (
                  {node.descendants})
                </Link>
              ) : (
                <ol className="comment-children">
                  {node.children.map((child) => (
                    <CommentNode key={child.id} node={child} level={level + 1} context={context} />
                  ))}
                </ol>
              ))}
          </>
        )}
      </div>
      <ReportDialog open={reporting} onOpenChange={setReporting} path={'/comments/' + node.id} />
      {post.canModerate && node.author && (
        <BanDialog
          slug={post.community.slug}
          user={node.author}
          open={banning}
          onOpenChange={setBanning}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t('forum.deleteCommentConfirm')}
        text={t('forum.deleteCommentText')}
        onConfirm={() =>
          void send('/comments/' + node.id, 'DELETE').catch((failure: unknown) =>
            toast(error(failure), 'error'),
          )
        }
      />
    </li>
  );
}

/** `base` is the page that shows the comments, when that is not the thread itself. */
export function Comments({ post, base: page }: { post: ForumPostDetail; base?: string }) {
  const { t, tp } = useI18n();
  const { session } = useSession();
  const params = useSearchParams();
  const [sort, setSort] = useState<ForumCommentSort>('best');
  const [revealed] = useRevealed('post:' + post.id);
  // Comments shown despite their episode mark; like threads, only for this tab.
  const [shownComments, setShownComments] = useState<string[]>([]);
  const withheld = post.withheld.length > 0;
  const query = useQuery({
    queryKey: [
      'forum',
      'comments',
      post.id,
      sort,
      session.user?.id ?? null,
      revealed,
      shownComments.join(','),
    ],
    enabled: !withheld,
    placeholderData: (previous) => previous,
    queryFn: () =>
      api<ForumCommentPage>(
        '/community/posts/' +
          post.id +
          '/comments?sort=' +
          sort +
          (revealed ? '&reveal=1' : '') +
          (shownComments.length ? '&revealComments=' + shownComments.join(',') : ''),
      ),
  });
  const { roots, byId } = useMemo(() => buildTree(query.data?.items ?? []), [query.data]);
  const base = page ?? threadHref(post);
  const focus = params.get('comment');
  // A deep reply (from a notification) opens on a branch close to it.
  let thread = params.get('thread');
  if (!thread && focus) {
    let node = byId.get(focus);
    let hops = 0;
    while (node?.parentId && node.depth >= VIEW_DEPTH && hops < 2) {
      node = byId.get(node.parentId);
      hops += 1;
    }
    if (node && node.depth >= VIEW_DEPTH) thread = node.id;
  }
  const root = thread ? byId.get(thread) : undefined;
  useEffect(() => {
    if (!focus || !query.data) return;
    const element = document.getElementById('comment-' + focus);
    element?.scrollIntoView({ block: 'center' });
  }, [focus, query.data]);
  const context: ThreadContext = {
    post,
    focus,
    base,
    reveal: (id) => setShownComments((list) => (list.includes(id) ? list : [...list, id])),
  };
  const sorts: { id: ForumCommentSort; label: string }[] = [
    { id: 'best', label: t('forum.sortBest') },
    { id: 'new', label: t('forum.sortNewest') },
    { id: 'old', label: t('forum.sortOld') },
  ];
  return (
    <section className="panel thread-comments" id="comments" aria-labelledby="comments-title">
      <div className="thread-comments-head">
        <h2 id="comments-title">
          {t('forum.commentsTitle')} <span className="count">{post.commentCount}</span>
        </h2>
        <div className="forum-sorts is-small" role="group" aria-label={t('forum.commentsTitle')}>
          {sorts.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={sort === item.id}
              onClick={() => setSort(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {withheld ? (
        <p className="muted thread-empty">{t('spoiler.commentsHidden')}</p>
      ) : post.canReply ? (
        <CommentForm post={post} placeholder={t('forum.commentPlaceholder')} />
      ) : post.locked ? (
        <p className="notice">
          <Lock size={14} aria-hidden="true" /> {t('forum.lockedText')}
        </p>
      ) : !session.user && post.state === 'VISIBLE' ? (
        <p className="notice">
          <a href={loginHref(base)}>{t('forum.loginToComment')}</a>
        </p>
      ) : null}
      {withheld ? null : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <div className="skeleton skeleton-block" />
      ) : root ? (
        <>
          <Link href={base} className="continue-thread is-back" scroll={false}>
            <ArrowLeft size={15} aria-hidden="true" /> {t('forum.backToThread')}
          </Link>
          <ol className="comment-tree">
            <CommentNode node={root} level={0} context={context} />
          </ol>
        </>
      ) : roots.length ? (
        <>
          <ol className="comment-tree">
            {roots.map((node) => (
              <CommentNode key={node.id} node={node} level={0} context={context} />
            ))}
          </ol>
          {query.data.truncated && <p className="muted small">{t('forum.truncated')}</p>}
        </>
      ) : (
        <p className="muted thread-empty">
          <MessagesSquare size={16} aria-hidden="true" /> {t('forum.noComments')}
        </p>
      )}
      <span className="sr-only">{tp('forum.comments', post.commentCount)}</span>
    </section>
  );
}

/* ---------- page ---------- */

export function ThreadPage({ slug, id }: { slug: string; id: string }) {
  const { t } = useI18n();
  const { session } = useSession();
  // A reveal (here or from the feed) lasts for this tab and shows the thread as a whole.
  const [revealed] = useRevealed('post:' + id);
  const query = useQuery({
    queryKey: ['forum', 'post', id, session.user?.id ?? null, revealed],
    placeholderData: (previous) => previous,
    queryFn: () => api<ForumPostDetail>('/community/posts/' + id + (revealed ? '?reveal=1' : '')),
    retry: (count, failure) =>
      !(failure instanceof ApiError && failure.status === 404) && count < 2,
  });
  const channel = useChannel(slug);
  let content: ReactNode;
  if (query.error)
    content =
      query.error instanceof ApiError && query.error.status === 404 ? (
        <EmptyState icon={MessagesSquare} title={t('forum.postNotFound')}>
          <Button asChild variant="secondary">
            <Link href={'/community/c/' + slug}>c/{slug}</Link>
          </Button>
        </EmptyState>
      ) : (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      );
  else if (!query.data) content = <div className="skeleton skeleton-block" />;
  else
    content = (
      <>
        <PostView post={query.data} />
        <Comments post={query.data} />
      </>
    );
  return (
    <div className="forum-channel is-thread" {...accentProps(channel.data?.accent)}>
      <div className="container page forum-layout">
        <main className="forum-main">
          <Link href={'/community/c/' + slug} className="thread-back">
            <ArrowLeft size={15} aria-hidden="true" /> c/{slug}
          </Link>
          {content}
        </main>
        <aside className="forum-side">
          {channel.data && <ChannelAbout channel={channel.data} />}
        </aside>
      </div>
    </div>
  );
}
