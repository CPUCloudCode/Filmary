import { describe, expect, it } from 'vitest';
import {
  activityReactionInput,
  channelInput,
  channelUpdateInput,
  companionFilter,
  defaultNotificationSettings,
  planInput,
  savedLibraryFilters,
  shareInput,
} from '../../packages/contracts/src/index.js';

const id = '00000000-0000-4000-8000-000000000001';

describe('watching together', () => {
  it('normalizes names and merges duplicates', () => {
    expect(
      planInput.parse({
        companions: { friends: ['lisa_1', 'lisa_1'], names: [' Oma ', 'oma', 'Tom  Kurz'] },
      }),
    ).toEqual({ companions: { friends: ['lisa_1'], names: ['Oma', 'Tom Kurz'] } });
  });
  it('rejects invalid usernames, long names and too many people', () => {
    expect(planInput.safeParse({ companions: { friends: ['Lisa!'], names: [] } }).success).toBe(
      false,
    );
    expect(
      planInput.safeParse({ companions: { friends: [], names: ['x'.repeat(41)] } }).success,
    ).toBe(false);
    expect(
      planInput.safeParse({
        companions: { friends: [], names: Array.from({ length: 21 }, (_, i) => 'n' + i) },
      }).success,
    ).toBe(false);
  });
  it('filters by @friend or by name', () => {
    expect(companionFilter.safeParse('@lisa_1').success).toBe(true);
    expect(companionFilter.safeParse('@Lisa').success).toBe(false);
    expect(companionFilter.safeParse('Oma').success).toBe(true);
    expect(savedLibraryFilters.parse({ with: '@lisa_1' })).toEqual({ with: '@lisa_1' });
  });
});

describe('activity reactions', () => {
  it('accept the fixed set only', () => {
    expect(
      activityReactionInput.safeParse({ kind: 'WATCH', id, reaction: 'fire', on: true }).success,
    ).toBe(true);
    expect(
      activityReactionInput.safeParse({ kind: 'WATCH', id, reaction: '🔥', on: true }).success,
    ).toBe(false);
    expect(
      activityReactionInput.safeParse({ kind: 'REVIEW', id, reaction: 'fire', on: true }).success,
    ).toBe(false);
  });
  it('notify in the app by default', () => {
    expect(defaultNotificationSettings.ACTIVITY_REACTION).toEqual({ app: true, email: false });
    expect(defaultNotificationSettings.COMMUNITY_REQUEST).toEqual({ app: true, email: false });
  });
});

describe('community traits', () => {
  const base = { slug: 'horror_club', name: 'Horror Club' };
  it('defaults to an open general community', () => {
    expect(channelInput.parse(base)).toMatchObject({
      kind: 'GENERAL',
      tags: [],
      language: null,
      access: 'OPEN',
    });
  });
  it('needs a password for password access and normalizes tags', () => {
    expect(channelInput.safeParse({ ...base, access: 'PASSWORD' }).success).toBe(false);
    expect(
      channelInput.parse({
        ...base,
        access: 'PASSWORD',
        password: 'geheim',
        tags: ['Horror', 'horror'],
      }).tags,
    ).toEqual(['horror']);
    expect(
      channelInput.safeParse({ ...base, tags: Array.from({ length: 9 }, (_, i) => 't' + i) })
        .success,
    ).toBe(false);
  });
  it('keeps spoiler marks out of community references', () => {
    expect(
      channelInput.safeParse({
        ...base,
        references: [{ kind: 'media', id, until: { season: 1, episode: 2 } }],
      }).success,
    ).toBe(false);
    expect(channelUpdateInput.safeParse({ kind: 'CLUB', language: 'de' }).success).toBe(true);
    expect(channelUpdateInput.safeParse({ kind: 'SECRET' }).success).toBe(false);
  });
});

describe('sharing with friends', () => {
  it('takes up to 20 distinct friends and a short note', () => {
    expect(
      shareInput.parse({ kind: 'media', target: id, recipients: ['lisa_1', 'lisa_1'] }),
    ).toEqual({
      kind: 'media',
      target: id,
      recipients: ['lisa_1'],
      message: '',
      recommend: false,
    });
    expect(
      shareInput.safeParse({
        kind: 'user',
        target: 'tom',
        recipients: Array.from({ length: 21 }, (_, i) => 'friend_' + i),
      }).success,
    ).toBe(false);
    expect(
      shareInput.safeParse({
        kind: 'community',
        target: 'general',
        recipients: ['lisa_1'],
        message: 'x'.repeat(301),
      }).success,
    ).toBe(false);
    expect(
      shareInput.safeParse({ kind: 'list', target: 'x', recipients: ['lisa_1'] }).success,
    ).toBe(false);
    expect(defaultNotificationSettings.SHARED).toEqual({ app: true, email: false });
  });
});
