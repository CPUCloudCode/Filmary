import { describe, expect, it } from 'vitest';
import {
  libraryInput,
  preferencesInput,
  publicPrivacy,
} from '../../packages/contracts/src/index.js';
import { sharedExtras } from '../../apps/api/src/library/shared-extras.js';

const owner = {
  visibility: 'PUBLIC' as const,
  privacy: publicPrivacy,
  criteriaSettings: {
    MOVIE: { custom: [{ key: 'x_ab12cd34', name: 'Soundtrack' }], weights: {}, hidden: [] },
  },
  criteriaVisibility: 'PRIVATE' as const,
  notesVisibility: 'PRIVATE' as const,
};
const entry = {
  visibility: 'PUBLIC' as const,
  notes: '  Lieblingsszene: das Finale ',
  criteria: { story: 80, x_ab12cd34: 95 },
  criteriaVisibility: null,
  notesVisibility: null,
};
const friends = ['PUBLIC', 'FOLLOWERS'] as const;

describe('shared criteria and notes', () => {
  it('stay private by default, also for friends', () => {
    expect(sharedExtras('MOVIE', owner, entry, friends)).toBeUndefined();
  });
  it('follow the account default where the entry keeps no own choice', () => {
    const shared = sharedExtras(
      'MOVIE',
      { ...owner, notesVisibility: 'FOLLOWERS' },
      entry,
      friends,
    );
    expect(shared).toEqual({ notes: 'Lieblingsszene: das Finale', criteria: [] });
    // Visitors who are no friends see nothing.
    expect(
      sharedExtras('MOVIE', { ...owner, notesVisibility: 'FOLLOWERS' }, entry, ['PUBLIC']),
    ).toBeUndefined();
  });
  it('use the own choice of an entry before the default, with own criteria names', () => {
    const shared = sharedExtras(
      'MOVIE',
      { ...owner, criteriaVisibility: 'PUBLIC' },
      { ...entry, criteriaVisibility: 'PUBLIC', notesVisibility: 'PRIVATE' },
      ['PUBLIC'],
    );
    expect(shared?.notes).toBe('');
    expect(shared?.criteria).toEqual([
      { key: 'story', name: null, value: 80 },
      { key: 'x_ab12cd34', name: 'Soundtrack', value: 95 },
    ]);
  });
  it('never reach further than the profile, the library area or the entry', () => {
    const open = { ...entry, criteriaVisibility: 'PUBLIC', notesVisibility: 'PUBLIC' } as const;
    expect(sharedExtras('MOVIE', owner, { ...open, visibility: 'FOLLOWERS' }, ['PUBLIC'])).toBe(
      undefined,
    );
    expect(sharedExtras('MOVIE', owner, { ...open, visibility: 'PRIVATE' }, friends)).toBe(
      undefined,
    );
    expect(
      sharedExtras(
        'MOVIE',
        { ...owner, privacy: { ...publicPrivacy, library: 'PRIVATE' } },
        open,
        friends,
      ),
    ).toBeUndefined();
    expect(sharedExtras('MOVIE', { ...owner, visibility: 'FOLLOWERS' }, open, ['PUBLIC'])).toBe(
      undefined,
    );
    expect(sharedExtras('MOVIE', owner, { ...open, visibility: 'FOLLOWERS' }, friends)?.notes).toBe(
      'Lieblingsszene: das Finale',
    );
  });
  it('accept the choices in the contracts (null = account default, missing = unchanged)', () => {
    const base = { status: 'COMPLETED' as const };
    expect(libraryInput.parse({ ...base, notesVisibility: null }).notesVisibility).toBeNull();
    expect(libraryInput.parse(base)).not.toHaveProperty('criteriaVisibility');
    expect(libraryInput.safeParse({ ...base, criteriaVisibility: 'EVERYONE' }).success).toBe(false);
    expect(preferencesInput.safeParse({ notesVisibility: 'FOLLOWERS' }).success).toBe(true);
    expect(preferencesInput.safeParse({ criteriaVisibility: null }).success).toBe(false);
  });
});
