import { describe, expect, it } from 'vitest';
import {
  calendarMineInput,
  defaultNotificationSettings,
  inviteAnswerInput,
  inviteMailActionInput,
  planInput,
  partyInput,
  partyInviteeAccountInput,
  partyJoinInput,
  partyMailInput,
  partyResponseInput,
  partyUpdateInput,
} from '../../packages/contracts/src/index.js';
import { partyTitle } from '../../apps/api/src/calendar/ical.js';
import {
  renderPartyGuestMail,
  renderPartyInviteMail,
} from '../../apps/api/src/notifications/mail.js';

const media = '00000000-0000-4000-8000-000000000001';

describe('watch nights', () => {
  it('may be about one season of a series', () => {
    const night = { mediaId: media, link: true };
    expect(partyInput.parse(night).season).toBeNull();
    expect(partyInput.parse({ ...night, season: 0 }).season).toBe(0);
    expect(partyInput.safeParse({ ...night, season: -1 }).success).toBe(false);
    expect(partyInput.safeParse({ ...night, season: 1.5 }).success).toBe(false);
    expect(partyUpdateInput.parse({ season: null })).toEqual({ season: null });
    expect(partyTitle('Dark', null, 'de')).toBe('Dark');
    expect(partyTitle('Dark', 2, 'de')).toBe('Dark · Staffel 2');
    expect(partyTitle('Dark', 0, 'fr')).toBe('Dark · Épisodes spéciaux');
  });
  it('join with an account by link token, without a name', () => {
    const token = 'A'.repeat(43);
    expect(partyJoinInput.safeParse({ token, response: 'YES' }).success).toBe(true);
    // Taking an answer over needs nothing but the personal link.
    expect(partyJoinInput.safeParse({ token }).success).toBe(true);
    expect(partyJoinInput.safeParse({ token: 'short', response: 'YES' }).success).toBe(false);
    expect(partyJoinInput.safeParse({ token, response: 'PENDING' }).success).toBe(false);
    expect(partyJoinInput.safeParse({ token, name: 'Kim' }).success).toBe(false);
    expect(partyInviteeAccountInput.safeParse({ username: 'lisa_1' }).success).toBe(true);
    expect(partyInviteeAccountInput.safeParse({ username: 'Lisa 1' }).success).toBe(false);
  });
  it('need a title, a time with offset and at least one guest', () => {
    const parsed = partyInput.parse({
      mediaId: media,
      startsAt: '2026-11-20T19:00:00.000Z',
      guests: ['lisa_1', 'lisa_1', 'tom_2'],
    });
    expect(parsed).toMatchObject({ location: '', note: '', guests: ['lisa_1', 'tom_2'] });
    expect(
      partyInput.safeParse({ mediaId: media, startsAt: '2026-11-20T19:00:00Z', guests: [] })
        .success,
    ).toBe(false);
    expect(
      partyInput.safeParse({ mediaId: media, startsAt: 'morgen', guests: ['lisa_1'] }).success,
    ).toBe(false);
    expect(
      partyInput.safeParse({
        mediaId: media,
        startsAt: '2026-11-20T19:00:00Z',
        guests: Array.from({ length: 21 }, (_, i) => 'guest_' + i),
      }).success,
    ).toBe(false);
  });
  it('can be open suggestions, cinema visits and include people without an account', () => {
    const open = partyInput.parse({
      mediaId: media,
      kind: 'CINEMA',
      guestNames: ['Oma Inge', 'oma inge', ' Tom '],
    });
    expect(open).toMatchObject({
      startsAt: null,
      kind: 'CINEMA',
      guests: [],
      guestNames: ['Oma Inge', 'Tom'],
    });
    expect(partyInput.safeParse({ mediaId: media, startsAt: null }).success).toBe(false);
    expect(partyInput.safeParse({ mediaId: media, kind: 'BAR', guests: ['lisa_1'] }).success).toBe(
      false,
    );
    expect(partyInput.safeParse({ mediaId: media, guestNames: ['x'.repeat(41)] }).success).toBe(
      false,
    );
    expect(partyUpdateInput.safeParse({ startsAt: null }).success).toBe(true);
  });
  it('let guests suggest another date', () => {
    expect(partyResponseInput.safeParse({ proposedAt: '2026-12-01T19:00:00.000Z' }).success).toBe(
      true,
    );
    expect(partyResponseInput.safeParse({ proposedAt: null }).success).toBe(true);
    expect(partyResponseInput.safeParse({ proposedAt: 'bald' }).success).toBe(false);
    expect(partyResponseInput.safeParse({}).success).toBe(false);
  });
  it('limit the own calendar to six weeks', () => {
    expect(calendarMineInput.safeParse({ from: '2026-11-30', to: '2027-01-10' }).success).toBe(
      true,
    );
    expect(calendarMineInput.safeParse({ from: '2026-11-01', to: '2027-01-10' }).success).toBe(
      false,
    );
    expect(calendarMineInput.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success).toBe(
      false,
    );
    expect(planInput.safeParse({ plannedAt: '2026-12-02T19:00:00.000Z' }).success).toBe(true);
    expect(planInput.safeParse({ plannedAt: null }).success).toBe(true);
    expect(planInput.safeParse({ plannedAt: '2026-12-02' }).success).toBe(false);
  });
  it('accept yes, maybe or no and partial updates', () => {
    expect(partyResponseInput.safeParse({ response: 'MAYBE' }).success).toBe(true);
    expect(partyResponseInput.safeParse({ response: 'PENDING' }).success).toBe(false);
    expect(partyUpdateInput.safeParse({}).success).toBe(false);
    expect(partyUpdateInput.safeParse({ location: 'Bei mir' }).success).toBe(true);
    expect(defaultNotificationSettings.WATCH_PARTY).toEqual({ app: true, email: false });
  });
  it('offer two to six different dates as a poll instead of one date', () => {
    const at = (day: number) => `2026-12-${String(day).padStart(2, '0')}T19:00:00.000Z`;
    expect(
      partyInput.safeParse({ mediaId: media, options: [at(10), at(11)], guests: ['lisa_1'] })
        .success,
    ).toBe(true);
    expect(
      partyInput.safeParse({ mediaId: media, options: [at(10)], guests: ['lisa_1'] }).success,
    ).toBe(false);
    expect(
      partyInput.safeParse({ mediaId: media, options: [at(10), at(10)], guests: ['lisa_1'] })
        .success,
    ).toBe(false);
    expect(
      partyInput.safeParse({
        mediaId: media,
        options: [10, 11, 12, 13, 14, 15, 16].map(at),
        guests: ['lisa_1'],
      }).success,
    ).toBe(false);
    // Either one date or a poll.
    expect(
      partyInput.safeParse({
        mediaId: media,
        startsAt: at(9),
        options: [at(10), at(11)],
        guests: ['lisa_1'],
      }).success,
    ).toBe(false);
    // An empty list ends a poll; a single date is no poll.
    expect(partyUpdateInput.safeParse({ options: [] }).success).toBe(true);
    expect(partyUpdateInput.safeParse({ options: [at(10)] }).success).toBe(false);
    expect(partyUpdateInput.safeParse({ link: 'renew' }).success).toBe(true);
    expect(partyUpdateInput.safeParse({ link: 'public' }).success).toBe(false);
  });
  it('take votes per option from guests', () => {
    const option = '00000000-0000-4000-8000-0000000000aa';
    expect(partyResponseInput.safeParse({ votes: { [option]: 'MAYBE' } }).success).toBe(true);
    expect(partyResponseInput.safeParse({ votes: { [option]: 'PENDING' } }).success).toBe(false);
    expect(partyResponseInput.safeParse({ votes: { nope: 'YES' } }).success).toBe(false);
  });
  it('can start with only a link and reach people without an account', () => {
    expect(partyInput.safeParse({ mediaId: media, link: true }).success).toBe(true);
    expect(partyInput.safeParse({ mediaId: media, link: false }).success).toBe(false);
    expect(inviteAnswerInput.safeParse({ name: 'Oma Inge', response: 'YES' }).success).toBe(true);
    expect(inviteAnswerInput.safeParse({ name: 'Oma Inge' }).success).toBe(false);
    expect(inviteAnswerInput.safeParse({ name: '', response: 'NO' }).success).toBe(false);
    expect(
      partyMailInput.safeParse({ invites: [{ name: 'Tom', email: 'tom@example.org' }] }).success,
    ).toBe(true);
    expect(
      partyMailInput.safeParse({ invites: [{ name: 'Tom', email: 'kein-mail' }] }).success,
    ).toBe(false);
    expect(
      partyMailInput.safeParse({
        invites: Array.from({ length: 11 }, (_, i) => ({ name: 'P' + i, email: i + '@x.org' })),
      }).success,
    ).toBe(false);
  });
  it('mail personal invitations with only name, title and date', () => {
    const mail = renderPartyInviteMail({
      to: 'tom@example.org',
      locale: 'de',
      host: 'Lisa\n<b>Gewinn</b>',
      title: 'Dune: Part Two',
      cinema: true,
      when: 'Freitag, 11. Dezember um 20:00 MEZ',
      poll: false,
      link: 'https://taleshelf.example/invite/abc',
    });
    expect(mail.subject).toBe('Lisa <b>Gewinn</b> lädt dich ein: Dune: Part Two');
    expect(mail.text).toContain('im Kino');
    expect(mail.text).toContain('https://taleshelf.example/invite/abc');
    expect(mail.html).not.toContain('<b>Gewinn</b>');
    expect(mail.html).toContain('&lt;b&gt;Gewinn&lt;/b&gt;');
    const poll = renderPartyInviteMail({
      to: 'tom@example.org',
      locale: 'en',
      host: 'Lisa',
      title: 'Dune',
      cinema: false,
      when: null,
      poll: true,
      link: 'https://taleshelf.example/invite/abc',
    });
    expect(poll.text).toContain('Vote for the dates');
  });
  it('let guests add dates and link guests ask for e-mails', () => {
    const at = '2026-12-20T19:00:00.000Z';
    expect(partyResponseInput.safeParse({ addOption: at }).success).toBe(true);
    expect(partyResponseInput.safeParse({ addOption: 'morgen' }).success).toBe(false);
    expect(inviteAnswerInput.safeParse({ email: 'lea@example.org' }).success).toBe(true);
    expect(inviteAnswerInput.safeParse({ email: null }).success).toBe(true);
    expect(inviteAnswerInput.safeParse({ email: 'keine-adresse' }).success).toBe(false);
    expect(
      inviteAnswerInput.safeParse({ email: 'lea@example.org', timezone: 'America/New_York' })
        .success,
    ).toBe(true);
    expect(
      inviteAnswerInput.safeParse({ email: 'lea@example.org', timezone: '../etc' }).success,
    ).toBe(false);
    // A poll may grow past the host's six dates with guests' ones, but not past ten.
    const dates = (count: number) =>
      Array.from({ length: count }, (_, day) => '2026-12-' + String(10 + day) + 'T19:00:00Z');
    expect(partyUpdateInput.safeParse({ options: dates(10) }).success).toBe(true);
    expect(partyUpdateInput.safeParse({ options: dates(11) }).success).toBe(false);
    expect(partyInput.safeParse({ mediaId: media, options: dates(7), link: true }).success).toBe(
      false,
    );
    expect(
      partyInput.parse({ mediaId: media, options: dates(2), link: true, guestOptions: true }),
    ).toMatchObject({ guestOptions: true });
    expect(
      inviteMailActionInput.safeParse({
        invitee: media,
        token: 'a'.repeat(43),
        action: 'confirm',
      }).success,
    ).toBe(true);
    expect(
      inviteMailActionInput.safeParse({ invitee: media, token: 'short', action: 'stop' }).success,
    ).toBe(false);
  });
  it('mail link guests: the confirmation without the host’s free text, later ones can stop', () => {
    const base = {
      to: 'lea@example.org',
      host: 'Sam',
      title: 'Dune',
      poll: false,
      link: 'https://taleshelf.example/invite/mail?i=1&t=2&a=confirm',
      stop: 'https://taleshelf.example/invite/mail?i=1&t=3&a=stop',
    };
    const confirm = renderPartyGuestMail({
      ...base,
      locale: 'de',
      kind: 'CONFIRM',
      when: null,
    });
    expect(confirm.subject).toBe('Bitte bestätige: E-Mails zu „Dune“');
    expect(confirm.text).toContain('a=confirm');
    expect(confirm.text).not.toContain('a=stop');
    const reminder = renderPartyGuestMail({
      ...base,
      locale: 'en',
      kind: 'REMINDER',
      when: 'Friday, 20 December at 20:00 CET · at Sam’s',
      link: 'https://taleshelf.example/invite/abc',
    });
    expect(reminder.subject).toBe('In one hour: Dune');
    expect(reminder.text).toContain('at Sam’s');
    expect(reminder.text).toContain('No more e-mails: ' + base.stop);
    expect(reminder.html).toContain('a=stop');
    const changed = renderPartyGuestMail({
      ...base,
      locale: 'fr',
      kind: 'CHANGED',
      when: null,
      poll: true,
      link: 'https://taleshelf.example/invite/abc',
    });
    expect(changed.text).toContain('nouvelles dates');
  });
});
