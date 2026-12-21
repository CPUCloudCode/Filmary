import { describe, expect, it } from 'vitest';
import {
  emailLinkIndex,
  emailMatchesHost,
  verificationEmailCodeInput,
  verificationEmailWait,
  verificationLink,
  verificationMethodInput,
  verificationRequestInput,
  verificationVoteInput,
} from '../../packages/contracts/src/index.js';
import { proofCode, tally } from '../../apps/api/src/verification/rules.js';

const request = {
  category: 'CREATOR',
  publicName: 'Example Channel',
  reason: 'I run a film review channel with a large audience and people copy my name.',
  links: [{ url: 'https://www.youtube.com/@example' }, { url: 'https://twitch.tv/example' }],
  proofIndex: 1,
  showLinks: true,
};

describe('verification requests', () => {
  it('accepts a complete request', () => {
    expect(verificationRequestInput.safeParse(request).success).toBe(true);
  });
  it('needs https links, a proof link among them and no duplicates', () => {
    const bad = [
      { ...request, links: [{ url: 'http://example.com' }], proofIndex: 0 },
      { ...request, links: [{ url: 'https://user:pw@example.com' }], proofIndex: 0 },
      { ...request, proofIndex: 2 },
      {
        ...request,
        links: [{ url: 'https://example.com/' }, { url: 'https://EXAMPLE.com' }],
        proofIndex: 0,
      },
      { ...request, links: [] },
    ];
    for (const input of bad) expect(verificationRequestInput.safeParse(input).success).toBe(false);
  });
  it('requires a reason of some substance', () => {
    expect(verificationRequestInput.safeParse({ ...request, reason: 'Famous.' }).success).toBe(
      false,
    );
  });
});

describe('verification votes', () => {
  it('requires the proof code for approvals and a reason for rejections', () => {
    expect(verificationVoteInput.safeParse({ verdict: 'APPROVE' }).success).toBe(false);
    expect(
      verificationVoteInput.safeParse({ verdict: 'APPROVE', codeConfirmed: true }).success,
    ).toBe(true);
    expect(verificationVoteInput.safeParse({ verdict: 'REJECT', comment: '' }).success).toBe(false);
    expect(
      verificationVoteInput.safeParse({ verdict: 'REJECT', comment: 'No code found.' }).success,
    ).toBe(true);
  });
  it('decides with one admin or two votes', () => {
    expect(tally([{ verdict: 'APPROVE', admin: false }]).approved).toBe(false);
    expect(tally([{ verdict: 'APPROVE', admin: true }]).approved).toBe(true);
    expect(
      tally([
        { verdict: 'APPROVE', admin: false },
        { verdict: 'APPROVE', admin: false },
      ]).approved,
    ).toBe(true);
    const split = tally([
      { verdict: 'APPROVE', admin: false },
      { verdict: 'REJECT', admin: false },
    ]);
    expect(split.approved).toBe(false);
    expect(split.rejected).toBe(false);
    expect(tally([{ verdict: 'REJECT', admin: true }]).rejected).toBe(true);
  });
});

describe('verification helpers', () => {
  it('recognises platforms and falls back to the host', () => {
    expect(verificationLink('https://www.youtube.com/@example').platform).toBe('YOUTUBE');
    expect(verificationLink('https://m.twitch.tv/example').platform).toBe('TWITCH');
    expect(verificationLink('https://twitter.com/example').platform).toBe('X');
    expect(verificationLink('https://de.wikipedia.org/wiki/Example').platform).toBe('WIKIPEDIA');
    expect(verificationLink('https://www.example.com/about')).toMatchObject({
      platform: 'WEBSITE',
      host: 'example.com',
    });
    // A look-alike domain is not the platform.
    expect(verificationLink('https://notyoutube.com/x').platform).toBe('WEBSITE');
  });
  it('gives each request of an account its own stable code', () => {
    const id = '7d0f6c1e-1c47-4c55-9a51-0d6c1f7c9a10';
    expect(proofCode(id, 0)).toMatch(/^taleshelf-[0-9a-z]{8}$/);
    expect(proofCode(id, 0)).toBe(proofCode(id, 0));
    expect(proofCode(id, 1)).not.toBe(proofCode(id, 0));
  });
});

describe('verification by official e-mail', () => {
  const studio = {
    ...request,
    category: 'ORGANIZATION',
    publicName: 'XY TV',
    links: [{ url: 'https://www.instagram.com/xytv' }, { url: 'https://www.xy.tv/about' }],
    proofIndex: 0,
    method: 'EMAIL',
    email: 'Presse@XY.tv',
  };

  it('accepts an address on the domain of a linked website', () => {
    const parsed = verificationRequestInput.safeParse(studio);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.email).toBe('presse@xy.tv');
    expect(emailLinkIndex('presse@xy.tv', studio.links)).toBe(1);
  });

  it('matches the same domain or one inside the other, never free or shared domains', () => {
    expect(emailMatchesHost('mail@xy.tv', 'www.xy.tv')).toBe(true);
    expect(emailMatchesHost('mail@xy.tv', 'presse.xy.tv')).toBe(true);
    expect(emailMatchesHost('mail@news.xy.tv', 'xy.tv')).toBe(true);
    expect(emailMatchesHost('mail@xy.tv.evil.com', 'xy.tv')).toBe(false);
    expect(emailMatchesHost('mail@notxy.tv', 'xy.tv')).toBe(false);
    expect(emailMatchesHost('someone@gmail.com', 'gmail.com')).toBe(false);
    expect(emailMatchesHost('me@studio.github.io', 'studio.github.io')).toBe(false);
  });

  it('only offers the mail proof to organisations and film & TV, with a matching website', () => {
    expect(verificationRequestInput.safeParse({ ...studio, category: 'INDUSTRY' }).success).toBe(
      true,
    );
    expect(verificationRequestInput.safeParse({ ...studio, category: 'CREATOR' }).success).toBe(
      false,
    );
    expect(verificationRequestInput.safeParse({ ...studio, email: undefined }).success).toBe(false);
    expect(
      verificationRequestInput.safeParse({ ...studio, email: 'press@other-studio.tv' }).success,
    ).toBe(false);
    // A social profile is no website: an instagram.com address proves nothing.
    expect(
      verificationRequestInput.safeParse({
        ...studio,
        links: [{ url: 'https://www.instagram.com/xytv' }],
        email: 'press@instagram.com',
      }).success,
    ).toBe(false);
  });

  it('waits longer after every code and stops after five', () => {
    expect(verificationEmailWait(0)).toBe(0);
    expect(verificationEmailWait(1)).toBe(1);
    expect(verificationEmailWait(2)).toBe(5);
    expect(verificationEmailWait(4)).toBe(60);
    expect(verificationEmailWait(5)).toBeNull();
  });

  it('validates codes and method switches', () => {
    expect(verificationEmailCodeInput.safeParse({ code: ' 012345 ' }).success).toBe(true);
    expect(verificationEmailCodeInput.safeParse({ code: '12345' }).success).toBe(false);
    expect(verificationMethodInput.safeParse({ method: 'CHANNEL', proofIndex: 1 }).success).toBe(
      true,
    );
    expect(verificationMethodInput.safeParse({ method: 'EMAIL', email: 'x' }).success).toBe(false);
  });
});
