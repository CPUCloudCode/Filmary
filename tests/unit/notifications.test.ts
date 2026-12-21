import { describe, expect, it } from 'vitest';
import { maskEmail, plainName, renderMail } from '../../apps/api/src/notifications/mail.js';
import { verifiedEmail } from '../../apps/api/src/auth/profile-identity.js';
import {
  defaultNotificationSettings,
  notificationReadInput,
  notificationSettings,
  notificationTypes,
} from '../../packages/contracts/src/index.js';

const actor = { displayName: 'Mia <script>alert(1)</script>', username: 'mia_watches' };

describe('notification e-mails', () => {
  it('escapes names in HTML and keeps subjects on one line', () => {
    const mail = renderMail({
      to: 'a@example.test',
      locale: 'de',
      type: 'FRIEND_REQUEST',
      actor: { ...actor, displayName: 'Mia\r\nBcc: evil@example.test' },
      origin: 'https://taleshelf.example',
    });
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.subject).toContain('Mia Bcc: evil@example.test');
    const html = renderMail({
      to: 'a@example.test',
      locale: 'en',
      type: 'FOLLOW',
      actor,
      origin: 'https://taleshelf.example',
    }).html;
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
  it('links requests to the notification page and others to the profile, in the chosen language', () => {
    const request = renderMail({
      to: 'a@example.test',
      locale: 'en',
      type: 'FRIEND_REQUEST',
      actor,
      origin: 'https://taleshelf.example',
    });
    expect(request.subject).toMatch(/wants to be friends/);
    expect(request.text).toContain('https://taleshelf.example/notifications');
    expect(request.text).toContain('https://taleshelf.example/settings?section=notifications');
    const follow = renderMail({
      to: 'a@example.test',
      locale: 'fr',
      type: 'FOLLOW',
      actor,
      origin: 'https://taleshelf.example',
    });
    expect(follow.text).toContain('https://taleshelf.example/u/mia_watches');
    expect(follow.subject).toMatch(/te suit/);
  });
  it('bounds and cleans display names', () => {
    expect(plainName('a\u0000b c')).toBe('a b c');
    expect(plainName('x'.repeat(200))).toHaveLength(60);
    expect(plainName('   ')).toBe('?');
  });
  it('masks addresses and only accepts verified ones', () => {
    expect(maskEmail('lena.film@example.test')).toBe('le***@example.test');
    expect(maskEmail(null)).toBeNull();
    expect(verifiedEmail('Lena@Example.TEST ', true)).toBe('lena@example.test');
    expect(verifiedEmail('lena@example.test', false)).toBeNull();
    expect(verifiedEmail('lena@example.test', 'true')).toBeNull();
    expect(verifiedEmail('not-an-address', true)).toBeNull();
  });
});

describe('notification settings', () => {
  it('starts with in-app on and e-mail off, the daily reminder fully opt-in', () => {
    for (const type of notificationTypes) {
      expect(defaultNotificationSettings[type]).toEqual({
        app: type !== 'DAILY_EPISODES',
        email: false,
      });
    }
    expect(notificationSettings.safeParse(defaultNotificationSettings).success).toBe(true);
  });
  it('rejects unknown types, channels and partial settings', () => {
    expect(
      notificationSettings.safeParse({ ...defaultNotificationSettings, MARKETING: { app: true } })
        .success,
    ).toBe(false);
    expect(
      notificationSettings.safeParse({
        ...defaultNotificationSettings,
        FOLLOW: { app: true, email: false, sms: true },
      }).success,
    ).toBe(false);
    expect(notificationSettings.safeParse({ FOLLOW: { app: true, email: true } }).success).toBe(
      false,
    );
  });
  it('limits read requests to well-formed ids', () => {
    expect(notificationReadInput.safeParse({}).success).toBe(true);
    expect(notificationReadInput.safeParse({ ids: [] }).success).toBe(false);
    expect(notificationReadInput.safeParse({ ids: ['1; DROP TABLE'] }).success).toBe(false);
    expect(
      notificationReadInput.safeParse({
        ids: Array.from({ length: 101 }, () => '6f1c8a0e-4b7e-4d8a-9c55-0d1b2c3d4e5f'),
      }).success,
    ).toBe(false);
  });
});
