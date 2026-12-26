import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import {
  excerpt,
  hotScore,
  keepForContext,
  threadOrder,
  wilson,
  windowStart,
} from '../../apps/api/src/community/ranking.js';
import {
  channelInput,
  communitySlug,
  forumCommentInput,
  forumReferenceInput,
  forumVoteInput,
  postInput,
} from '../../packages/contracts/src/index.js';

const fromWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { createElement } = fromWeb('react') as typeof import('react');
const { renderToStaticMarkup } = fromWeb('react-dom/server') as typeof import('react-dom/server');
vi.mock('../../apps/web/src/i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
const { Markdown } = await import('../../apps/web/src/components/shared/media/markdown.js');
// As after the reader's choice to load external media.
const render = (text: string) => renderToStaticMarkup(createElement(Markdown, { text, own: true }));

const at = (hours: number) => new Date(Date.UTC(2026, 10, 1) + hours * 3_600_000);
const row = (
  id: string,
  parentId: string | null,
  score: number,
  upvotes: number,
  hour: number,
) => ({
  id,
  parentId,
  score,
  upvotes,
  createdAt: at(hour),
});

describe('forum ranking', () => {
  it('lets a fresh thread with some votes pass an old one with many', () => {
    expect(hotScore(10, at(48))).toBeGreaterThan(hotScore(100, at(0)));
    expect(hotScore(100, at(10))).toBeGreaterThan(hotScore(10, at(10)));
    expect(hotScore(-5, at(10))).toBeLessThan(hotScore(0, at(10)));
  });
  it('ranks comments by confidence, not by raw difference', () => {
    expect(wilson(0, 0)).toBe(0);
    expect(wilson(100, 5)).toBeGreaterThan(wilson(3, 0));
    expect(wilson(3, 0)).toBeGreaterThan(wilson(3, 3));
  });
  it('builds time windows for top lists', () => {
    const now = Date.UTC(2026, 10, 9);
    expect(windowStart('all', now)).toBeNull();
    expect(windowStart('week', now)!.getTime()).toBe(now - 7 * 86_400_000);
  });
});

describe('comment threads', () => {
  const rows = [
    row('a', null, 1, 1, 0),
    row('b', null, 10, 10, 1),
    row('a1', 'a', 0, 0, 2),
    row('b1', 'b', 5, 5, 3),
    row('b2', 'b', 9, 9, 4),
    row('b1x', 'b1', 0, 0, 5),
  ];
  it('keeps replies right after their parent, siblings in the chosen order', () => {
    expect(threadOrder(rows, 'best').map((item) => item.id)).toEqual([
      'b',
      'b2',
      'b1',
      'b1x',
      'a',
      'a1',
    ]);
    expect(threadOrder(rows, 'old').map((item) => item.id)).toEqual([
      'a',
      'a1',
      'b',
      'b1',
      'b1x',
      'b2',
    ]);
    expect(threadOrder(rows, 'new')[0]!.id).toBe('b');
  });
  it('handles very deep nesting without recursion limits', () => {
    const deep = Array.from({ length: 20_000 }, (_, index) =>
      row('c' + index, index ? 'c' + (index - 1) : null, 0, 0, index),
    );
    const ordered = threadOrder(deep, 'best');
    expect(ordered).toHaveLength(20_000);
    expect(ordered.at(-1)!.id).toBe('c19999');
  });
  it('shows orphans at the top level and keeps placeholders only for context', () => {
    expect(threadOrder([row('x', 'gone', 0, 0, 0)], 'best').map((item) => item.id)).toEqual(['x']);
    const keep = keepForContext(
      [
        { id: 'deleted', parentId: null },
        { id: 'reply', parentId: 'deleted' },
        { id: 'lonely-deleted', parentId: null },
      ],
      new Set(['reply']),
    );
    expect([...keep].sort()).toEqual(['deleted', 'reply']);
  });
  it('previews posts as plain text and never leaks spoilers', () => {
    const text = excerpt(
      '# Hi\n**Matrix** ist [großartig](https://x.y) ||Neo stirbt|| `code`\n> quote',
    );
    expect(text).toBe('Hi Matrix ist großartig ▒▒▒ code quote');
    expect(excerpt('x'.repeat(400)).length).toBe(260);
  });
});

describe('forum input rules', () => {
  it('validates channel short names', () => {
    expect(communitySlug.safeParse('breaking_bad').success).toBe(true);
    expect(communitySlug.parse('Dune2')).toBe('dune2');
    for (const bad of ['ab', '_lead', 'with space', 'x'.repeat(25), 'ümlaut'])
      expect(communitySlug.safeParse(bad).success).toBe(false);
    expect(channelInput.safeParse({ slug: 'films', name: 'Filme' }).success).toBe(true);
    expect(channelInput.safeParse({ slug: 'films', name: 'Fi' }).success).toBe(false);
  });
  it('limits posts, references, comments and votes', () => {
    const media = { kind: 'media', id: '6f1c8a0e-4b7e-4d8a-9c55-0d1b2c3d4e5f' };
    expect(postInput.safeParse({ community: 'films', title: 'Gute Frage' }).success).toBe(true);
    expect(postInput.safeParse({ community: 'films', title: 'x' }).success).toBe(false);
    expect(
      postInput.safeParse({ community: 'films', title: 'Doppelt', references: [media, media] })
        .success,
    ).toBe(false);
    expect(
      postInput.safeParse({
        community: 'films',
        title: 'Zu viele',
        references: Array.from({ length: 6 }, (_, index) => ({
          kind: 'person',
          id: String(index + 1),
        })),
      }).success,
    ).toBe(false);
    expect(forumReferenceInput.safeParse({ kind: 'person', id: '0' }).success).toBe(false);
    expect(forumReferenceInput.safeParse({ kind: 'media', id: 'not-a-uuid' }).success).toBe(false);
    expect(forumCommentInput.safeParse({ body: '   ' }).success).toBe(false);
    expect(forumVoteInput.safeParse({ value: 2 }).success).toBe(false);
    expect(forumVoteInput.safeParse({ value: -1 }).success).toBe(true);
  });
});

describe('in-app links in user text', () => {
  it('renders titles, people, profiles and threads as internal chips', () => {
    const html = render(
      '[Matrix](/media/6f1c8a0e-4b7e-4d8a-9c55-0d1b2c3d4e5f) und [Keanu](/person/6384) – ' +
        '[Mia](/u/mia_watches) in [c/scifi](/community/c/scifi)',
    );
    expect(html).toContain('class="md-mention is-media" href="/media/6f1c8a0e');
    expect(html).toContain('href="/person/6384"');
    expect(html).toContain('href="/u/mia_watches"');
    expect(html).toContain('href="/community/c/scifi"');
    expect(html).not.toContain('target="_blank"');
  });
  it('does not treat other relative or protocol-relative paths as internal', () => {
    const html = render(
      '[a](//evil.example/x) [b](/media/../../settings) [c](/api/me/export) [d](javascript:alert(1))',
    );
    expect(html).not.toContain('href="//evil');
    expect(html).not.toContain('href="/media/..');
    expect(html).not.toContain('href="/api');
    expect(html).not.toContain('javascript:');
  });
});

describe('mentions, pictures and polls', () => {
  it('finds @mentions outside code, but not e-mail addresses or paths', async () => {
    const { mentionsIn } = await import('../../apps/api/src/community/ranking.js');
    expect(mentionsIn('Hey @Mia_Watches und @ben, schau mal! @mia_watches')).toEqual([
      'mia_watches',
      'ben',
    ]);
    expect(mentionsIn('mail@example.test /@path `@code` ```\n@block\n``` @x')).toEqual([]);
    expect(mentionsIn(Array.from({ length: 20 }, (_, i) => '@user' + i).join(' '))).toHaveLength(
      10,
    );
  });
  it('turns direct image and Giphy links into pictures, other links stay links', async () => {
    const { directImage } = await import('../../apps/web/src/lib/bio.js');
    expect(directImage('https://i.example.org/cat.GIF?x=1')).toBe(
      'https://i.example.org/cat.GIF?x=1',
    );
    expect(directImage('https://giphy.com/gifs/happy-dance-l0MYt5jPR6QX5pnqM')).toBe(
      'https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif',
    );
    expect(directImage('http://i.example.org/cat.gif')).toBeNull();
    expect(directImage('https://example.org/article')).toBeNull();
    const html = render('Schau:\nhttps://i.example.org/cat.gif\n@mia_watches findet das gut');
    expect(html).toContain('src="https://i.example.org/cat.gif"');
    expect(html).toContain('href="/u/mia_watches"');
    expect(render('mail@example.test')).not.toContain('href="/u/');
  });
  it('accepts polls with 2–6 distinct answers and fixed durations', () => {
    const base = { community: 'films', title: 'Abstimmung' };
    expect(postInput.safeParse({ ...base, poll: { options: ['Ja', 'Nein'] } }).success).toBe(true);
    expect(postInput.safeParse({ ...base, poll: { options: ['Ja'] } }).success).toBe(false);
    expect(postInput.safeParse({ ...base, poll: { options: ['Ja', 'ja'] } }).success).toBe(false);
    expect(
      postInput.safeParse({ ...base, poll: { options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] } })
        .success,
    ).toBe(false);
    expect(postInput.safeParse({ ...base, poll: { options: ['a', 'b'], days: 2 } }).success).toBe(
      false,
    );
    expect(postInput.safeParse({ ...base, poll: { options: ['a', 'b'], days: 7 } }).success).toBe(
      true,
    );
  });
});
