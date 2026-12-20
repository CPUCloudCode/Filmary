import { z } from 'zod';
import type { UserRef } from './index.js';

/**
 * Profile verification. People of public interest ask for a verified badge with a reason, links
 * to their official channels and a proof code they place on one of those channels. One admin or
 * two moderators decide (the same rule as book proposals); an admin can revoke it later.
 */
export const verificationCategories = [
  'CREATOR',
  'CRITIC',
  'INDUSTRY',
  'ORGANIZATION',
  'PUBLIC_FIGURE',
] as const;
export type VerificationCategory = (typeof verificationCategories)[number];
export type VerificationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'REVOKED';
/** One admin decides alone; otherwise two votes of moderators or admins. */
export const VERIFICATION_RULE = { admins: 1, moderators: 2 } as const;
export const VERIFICATION_LINKS_MAX = 5;
/** Waiting time after a rejection before the next request. */
export const VERIFICATION_COOLDOWN_DAYS = 30;
export const VERIFICATION_REASON_MIN = 40;

/**
 * How the request proves who is behind it: a code placed on a linked channel (bio, description)
 * or, for organisations and film & TV, a code sent to an address on the domain of their website.
 */
export const verificationMethods = ['CHANNEL', 'EMAIL'] as const;
export type VerificationMethod = (typeof verificationMethods)[number];
export const VERIFICATION_EMAIL_CATEGORIES: readonly VerificationCategory[] = [
  'INDUSTRY',
  'ORGANIZATION',
];
/** Codes per request before a moderator has to unlock sending again. */
export const VERIFICATION_EMAIL_SENDS_MAX = 5;
/** Minutes to wait after the 1st, 2nd, 3rd and 4th code before the next one. */
export const VERIFICATION_EMAIL_WAIT_MINUTES = [1, 5, 15, 60] as const;
export const VERIFICATION_EMAIL_CODE_MINUTES = 30;
/** Wrong entries per code; then the code is void and a new one has to be requested. */
export const VERIFICATION_EMAIL_ATTEMPTS = 5;

/** Minutes until the next code after `sends` codes, or null when the limit is reached. */
export function verificationEmailWait(sends: number): number | null {
  if (sends >= VERIFICATION_EMAIL_SENDS_MAX) return null;
  if (sends <= 0) return 0;
  return VERIFICATION_EMAIL_WAIT_MINUTES[
    Math.min(sends, VERIFICATION_EMAIL_WAIT_MINUTES.length) - 1
  ]!;
}

/**
 * Addresses anyone can sign up for prove nothing about a domain. Hosted sites (github.io,
 * wordpress.com …) share one domain between many owners, so they cannot carry the mail proof.
 */
const sharedDomains = [
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'outlook.de',
  'hotmail.com',
  'hotmail.de',
  'hotmail.fr',
  'hotmail.it',
  'hotmail.es',
  'live.com',
  'live.de',
  'msn.com',
  'yahoo.com',
  'yahoo.de',
  'yahoo.fr',
  'yahoo.it',
  'yahoo.es',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'aol.de',
  'gmx.de',
  'gmx.net',
  'gmx.at',
  'gmx.ch',
  'gmx.com',
  'web.de',
  't-online.de',
  'freenet.de',
  'arcor.de',
  'posteo.de',
  'mailbox.org',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'tutanota.com',
  'tutanota.de',
  'tuta.io',
  'mail.com',
  'zoho.com',
  'yandex.com',
  'yandex.ru',
  'mail.ru',
  'fastmail.com',
  'hey.com',
  'qq.com',
  '163.com',
  'libero.it',
  'virgilio.it',
  'orange.fr',
  'free.fr',
  'laposte.net',
  'wanadoo.fr',
  'sfr.fr',
  'telefonica.net',
  'seznam.cz',
  'github.io',
  'gitlab.io',
  'wordpress.com',
  'blogspot.com',
  'wixsite.com',
  'squarespace.com',
  'webflow.io',
  'carrd.co',
  'linktr.ee',
  'beacons.ai',
  'notion.site',
  'substack.com',
  'medium.com',
  'tumblr.com',
  'netlify.app',
  'vercel.app',
  'pages.dev',
  'jimdosite.com',
  'strikingly.com',
  'weebly.com',
];
export function isSharedDomain(domain: string) {
  const value = domain.toLowerCase();
  return sharedDomains.some((item) => value === item || value.endsWith('.' + item));
}
const bareHost = (host: string) =>
  host
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
/** Domain of an address, lower case; empty when it is no address. */
export function emailDomain(email: string) {
  const at = email.lastIndexOf('@');
  return at > 0 ? bareHost(email.slice(at + 1)) : '';
}
/**
 * Does an address belong to a website? The same domain, or one inside the other
 * (mail@xy.tv for presse.xy.tv, mail@news.xy.tv for xy.tv). Shared and free domains never do.
 */
export function emailMatchesHost(email: string, host: string) {
  const domain = emailDomain(email);
  const site = bareHost(host);
  if (!domain.includes('.') || !site.includes('.')) return false;
  if (isSharedDomain(domain) || isSharedDomain(site)) return false;
  return domain === site || domain.endsWith('.' + site) || site.endsWith('.' + domain);
}
/** Index of the first link (a website, not a social platform) the address belongs to, or -1. */
export function emailLinkIndex(email: string, links: { url: string }[]) {
  return links.findIndex((link) => {
    const parsed = verificationLink(link.url);
    return parsed.platform === 'WEBSITE' && emailMatchesHost(email, parsed.host);
  });
}
const officialEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Bitte eine gültige E-Mail-Adresse angeben.'));

const httpsLink = z
  .string()
  .trim()
  .max(300)
  .refine((value) => {
    if (!/^https:\/\/[^\s]+$/.test(value)) return false;
    try {
      const url = new URL(value);
      return url.hostname.includes('.') && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Bitte eine vollständige https-Adresse angeben.');

export const verificationRequestInput = z
  .object({
    category: z.enum(verificationCategories),
    publicName: z.string().trim().min(2).max(60),
    reason: z.string().trim().min(VERIFICATION_REASON_MIN).max(2000),
    links: z
      .array(z.object({ url: httpsLink }).strict())
      .min(1)
      .max(VERIFICATION_LINKS_MAX),
    /** Index in `links` of the channel that carries the proof code. */
    proofIndex: z
      .number()
      .int()
      .min(0)
      .max(VERIFICATION_LINKS_MAX - 1),
    showLinks: z.boolean(),
    method: z.enum(verificationMethods).default('CHANNEL'),
    /** EMAIL: official address on the domain of one of the linked websites. */
    email: officialEmail.optional(),
  })
  .strict()
  .refine(
    (value) => value.method !== 'EMAIL' || VERIFICATION_EMAIL_CATEGORIES.includes(value.category),
    {
      message: 'Der E-Mail-Weg gibt es für Organisationen sowie Film & Fernsehen.',
      path: ['method'],
    },
  )
  .refine((value) => value.method !== 'EMAIL' || !!value.email, {
    message: 'Bitte die offizielle E-Mail-Adresse angeben.',
    path: ['email'],
  })
  .refine(
    (value) =>
      value.method !== 'EMAIL' || !value.email || emailLinkIndex(value.email, value.links) >= 0,
    {
      message: 'Die Adresse muss zur Domain einer deiner angegebenen Websites gehören.',
      path: ['email'],
    },
  )
  .refine((value) => value.proofIndex < value.links.length, {
    message: 'Der Nachweis-Link muss einer der angegebenen Links sein.',
    path: ['proofIndex'],
  })
  .refine(
    (value) =>
      new Set(value.links.map((link) => link.url.replace(/\/+$/, '').toLowerCase())).size ===
      value.links.length,
    { message: 'Jeder Link nur einmal.', path: ['links'] },
  );
export type VerificationRequestInput = z.infer<typeof verificationRequestInput>;

export const verificationVoteInput = z
  .object({
    verdict: z.enum(['APPROVE', 'REJECT']),
    comment: z.string().trim().max(500).default(''),
    /** Required for an approval: the reviewer found the proof code on the proof channel. */
    codeConfirmed: z.boolean().default(false),
  })
  .strict()
  .refine((value) => value.verdict !== 'APPROVE' || value.codeConfirmed, {
    message: 'Bestätige, dass du den Nachweis-Code gefunden hast.',
    path: ['codeConfirmed'],
  })
  .refine((value) => value.verdict !== 'REJECT' || value.comment.length >= 5, {
    message: 'Bitte begründe die Ablehnung kurz.',
    path: ['comment'],
  });
export const verificationRevokeInput = z
  .object({ reason: z.string().trim().min(5).max(500) })
  .strict();
export const verificationQueueQuery = z
  .object({ status: z.enum(['PENDING', 'DECIDED']).default('PENDING') })
  .strict();
/** Switch an open request to another proof, or send the mail code to a corrected address. */
export const verificationMethodInput = z.discriminatedUnion('method', [
  z
    .object({
      method: z.literal('CHANNEL'),
      proofIndex: z
        .number()
        .int()
        .min(0)
        .max(VERIFICATION_LINKS_MAX - 1),
    })
    .strict(),
  z.object({ method: z.literal('EMAIL'), email: officialEmail }).strict(),
]);
export const verificationEmailCodeInput = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Der Code hat sechs Ziffern.'),
  })
  .strict();

export const verificationPlatforms = [
  'YOUTUBE',
  'TWITCH',
  'INSTAGRAM',
  'TIKTOK',
  'X',
  'BLUESKY',
  'THREADS',
  'FACEBOOK',
  'LETTERBOXD',
  'IMDB',
  'WIKIPEDIA',
  'WEBSITE',
] as const;
export type VerificationPlatform = (typeof verificationPlatforms)[number];
const platformHosts: [VerificationPlatform, string[]][] = [
  ['YOUTUBE', ['youtube.com', 'youtu.be']],
  ['TWITCH', ['twitch.tv']],
  ['INSTAGRAM', ['instagram.com']],
  ['TIKTOK', ['tiktok.com']],
  ['X', ['x.com', 'twitter.com']],
  ['BLUESKY', ['bsky.app']],
  ['THREADS', ['threads.net', 'threads.com']],
  ['FACEBOOK', ['facebook.com']],
  ['LETTERBOXD', ['letterboxd.com']],
  ['IMDB', ['imdb.com']],
  ['WIKIPEDIA', ['wikipedia.org']],
];
/** Platform and readable host of a link, for labels and icons. */
export function verificationLink(url: string): {
  url: string;
  platform: VerificationPlatform;
  host: string;
} {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\.|^m\./, '');
  } catch {
    // Stored links were validated on write; keep the raw value otherwise.
  }
  const platform =
    platformHosts.find(([, hosts]) =>
      hosts.some((item) => host === item || host.endsWith('.' + item)),
    )?.[0] ?? 'WEBSITE';
  return { url, platform, host };
}

/** The badge on a profile: whose account it is, since when and through which channels. */
export interface ProfileVerification {
  name: string;
  category: VerificationCategory;
  verifiedAt: string;
  /** Empty when the owner chose not to show the confirmed channels. */
  links: ReturnType<typeof verificationLink>[];
}
export interface VerificationVoteItem {
  reviewer: UserRef;
  role: 'ADMIN' | 'MODERATOR';
  verdict: 'APPROVE' | 'REJECT';
  codeConfirmed: boolean;
  comment: string;
  createdAt: string;
}
/** Progress of the mail proof; the requester sees their own address, reviewers too. */
export interface VerificationEmailState {
  address: string;
  domain: string;
  /** Codes sent since the last unlock, of VERIFICATION_EMAIL_SENDS_MAX. */
  sends: number;
  lastSentAt: string | null;
  /** When the next code may be requested; null when sending is locked. */
  nextSendAt: string | null;
  /** The current code is valid until then (null: no valid code). */
  codeExpiresAt: string | null;
  attemptsLeft: number;
  verifiedAt: string | null;
  /** Every code used up: a moderator unlocks sending, or the requester switches to the bio code. */
  locked: boolean;
  /** How often moderators unlocked sending for this request. */
  unlocks: number;
}
export interface VerificationRequestItem {
  id: string;
  status: VerificationStatus;
  method: VerificationMethod;
  email: VerificationEmailState | null;
  category: VerificationCategory;
  publicName: string;
  reason: string;
  links: ReturnType<typeof verificationLink>[];
  proofUrl: string;
  code: string;
  showLinks: boolean;
  decisionReason: string | null;
  createdAt: string;
  decidedAt: string | null;
}
export type VerificationBlock = 'PRIVATE_PROFILE' | 'COOLDOWN' | 'SANCTIONED' | null;
export interface MyVerification {
  /** Open or active request; null when there is none. */
  current: VerificationRequestItem | null;
  /** Earlier requests, newest first (at most five). */
  history: VerificationRequestItem[];
  /** Code for the next request; shown in the form so it can be placed before sending. */
  code: string;
  /** Why no new request is possible right now (`until` for the cooldown). */
  blocked: VerificationBlock;
  until: string | null;
  /** Approvals the open request has so far (one admin or two moderators decide). */
  approvals: number;
  /** Whether this server can send mail at all; without it the mail proof is not offered. */
  emailAvailable: boolean;
}
export interface VerificationQueueItem extends VerificationRequestItem {
  user: UserRef;
  account: {
    memberSince: string;
    visibility: 'PRIVATE' | 'FOLLOWERS' | 'PUBLIC';
    followers: number;
    entries: number;
    /** Earlier requests of the same person, including rejected ones. */
    previousRequests: number;
  };
  votes: VerificationVoteItem[];
  tally: { approvals: number; rejections: number; adminApproved: boolean };
  /** The viewer's own vote, if any. */
  myVote: 'APPROVE' | 'REJECT' | null;
  /** Reviewers never decide on their own request. */
  canVote: boolean;
  decidedBy: UserRef | null;
}
export interface VerificationQueue {
  items: VerificationQueueItem[];
  pending: number;
}
