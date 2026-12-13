import { describe, expect, it } from 'vitest';
import {
  episodeCode,
  episodeMark,
  forumReferenceInput,
  reviewInput,
} from '../../packages/contracts/src/index.js';
import {
  clearsMark,
  compareMarks,
  furthestSeen,
  inheritedMarks,
  type SeenEpisode,
} from '../../apps/api/src/spoilers/rules.js';
import { renderMail } from '../../apps/api/src/notifications/mail.js';

const series = (watched: string): SeenEpisode[] => {
  // "S1:xx-|S2:x--" style: x watched, - unseen
  return watched.split('|').flatMap((part) => {
    const [season, marks] = part.split(':');
    return [...marks!].map((mark, index) => ({
      season: Number(season!.slice(1)),
      episode: index + 1,
      watched: mark === 'x',
    }));
  });
};

describe('progress-based spoiler rule', () => {
  it('clears content up to the furthest gapless episode', () => {
    const list = series('S1:xxx|S2:xx--');
    expect(clearsMark(list, [], { season: 2, episode: 2 }, false)).toBe(true);
    expect(clearsMark(list, [], { season: 1, episode: 3 }, false)).toBe(true);
    expect(clearsMark(list, [], { season: 2, episode: 3 }, false)).toBe(false);
    expect(furthestSeen(list)).toEqual({ season: 2, episode: 2 });
  });

  it('counts skipped episodes as unseen', () => {
    const list = series('S1:x-x|S2:xxxx');
    expect(clearsMark(list, [], { season: 2, episode: 4 }, false)).toBe(false);
    expect(clearsMark(list, [], { season: 1, episode: 1 }, false)).toBe(true);
    expect(furthestSeen(list)).toEqual({ season: 1, episode: 1 });
  });

  it('keeps unknown episodes and seasons without imported episodes hidden', () => {
    const list = series('S1:xxx');
    expect(clearsMark(list, [], { season: 1, episode: 9 }, false)).toBe(false);
    expect(clearsMark(list, [2], { season: 3, episode: 1 }, false)).toBe(false);
    expect(clearsMark(list, [2], { season: 1, episode: 3 }, false)).toBe(true);
    expect(clearsMark([], [], { season: 1, episode: 1 }, false)).toBe(false);
    expect(furthestSeen(series('S1:-xx'))).toBeNull();
  });

  it('clears everything for completed series', () => {
    expect(clearsMark(series('S1:---'), [1], { season: 4, episode: 2 }, true)).toBe(true);
  });
});

describe('spoiler contracts', () => {
  it('accepts regular episodes only and formats codes', () => {
    expect(episodeMark.safeParse({ season: 0, episode: 1 }).success).toBe(false);
    expect(episodeMark.safeParse({ season: 2, episode: 0 }).success).toBe(false);
    expect(episodeCode({ season: 2, episode: 4 })).toBe('S02E04');
    expect(episodeCode({ season: 12, episode: 104 })).toBe('S12E104');
  });

  it('reviews and post references carry an optional episode', () => {
    const review = reviewInput.parse({ title: 'Wow', body: 'Kurz' });
    expect(review.spoilerUntil).toBeNull();
    expect(
      reviewInput.parse({ title: 'Wow', body: 'Kurz', spoilerUntil: { season: 1, episode: 8 } })
        .spoilerUntil,
    ).toEqual({ season: 1, episode: 8 });
    const id = '00000000-0000-4000-8000-000000000001';
    expect(
      forumReferenceInput.safeParse({ kind: 'media', id, until: { season: 3, episode: 2 } })
        .success,
    ).toBe(true);
    expect(
      forumReferenceInput.safeParse({ kind: 'person', id: '12', until: { season: 1, episode: 1 } })
        .success,
    ).toBe(false);
  });
});

describe('notification e-mails for withheld threads', () => {
  it('replace the thread title with the episode requirement', () => {
    const mail = renderMail({
      to: 'a@example.org',
      locale: 'de',
      type: 'POST_REPLY',
      actor: { displayName: 'Mia', username: 'mia' },
      origin: 'http://localhost:4180',
      thread: {
        postId: 'p',
        commentId: null,
        title: 'Der Tod von Figur X',
        community: 'serien',
        withheld: 'S03E09',
      },
    });
    expect(mail.text).toContain('Spoiler bis S03E09');
    expect(mail.text).not.toContain('Figur X');
    expect(mail.html).not.toContain('Figur X');
  });
});

describe('comment episode marks', () => {
  const row = (
    id: string,
    parentId: string | null,
    mark?: [string, number, number],
  ): Parameters<typeof inheritedMarks>[0][number] => ({
    id,
    parentId,
    mediaId: mark?.[0] ?? null,
    season: mark?.[1] ?? null,
    episode: mark?.[2] ?? null,
  });

  it('orders episodes by season, then episode', () => {
    expect(compareMarks({ season: 1, episode: 9 }, { season: 2, episode: 1 })).toBeLessThan(0);
    expect(compareMarks({ season: 2, episode: 3 }, { season: 2, episode: 3 })).toBe(0);
    expect(compareMarks({ season: 2, episode: 4 }, { season: 2, episode: 3 })).toBeGreaterThan(0);
  });

  it('passes marks down to replies and keeps the furthest episode per series', () => {
    const marks = inheritedMarks([
      row('a', null, ['show', 2, 4]),
      row('b', 'a'),
      row('c', 'b', ['show', 1, 9]),
      row('d', 'c', ['show', 3, 1]),
      row('e', 'd', ['other', 1, 2]),
      row('free', null),
    ]);
    expect(marks.get('a')).toEqual([{ mediaId: 'show', until: { season: 2, episode: 4 } }]);
    // A reply without its own mark still presupposes what it answers.
    expect(marks.get('b')).toEqual([{ mediaId: 'show', until: { season: 2, episode: 4 } }]);
    // An earlier episode further down does not lower the requirement.
    expect(marks.get('c')).toEqual([{ mediaId: 'show', until: { season: 2, episode: 4 } }]);
    expect(marks.get('d')).toEqual([{ mediaId: 'show', until: { season: 3, episode: 1 } }]);
    expect(marks.get('e')).toEqual([
      { mediaId: 'show', until: { season: 3, episode: 1 } },
      { mediaId: 'other', until: { season: 1, episode: 2 } },
    ]);
    expect(marks.has('free')).toBe(false);
  });

  it('survives missing parents and cycles', () => {
    const marks = inheritedMarks([
      row('x', 'missing', ['show', 1, 1]),
      row('y', 'z'),
      row('z', 'y', ['show', 1, 2]),
    ]);
    expect(marks.get('x')).toEqual([{ mediaId: 'show', until: { season: 1, episode: 1 } }]);
    expect(marks.get('y')).toEqual([{ mediaId: 'show', until: { season: 1, episode: 2 } }]);
    expect(marks.get('z')).toEqual([{ mediaId: 'show', until: { season: 1, episode: 2 } }]);
  });
});
