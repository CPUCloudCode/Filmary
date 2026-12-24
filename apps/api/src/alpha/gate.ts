import { createHash, randomBytes } from 'node:crypto';
import express, { type Request, type Response } from 'express';
import type { Redis } from 'ioredis';
import { requestLocale } from '../i18n.js';
import type { Environment } from '../platform.js';
import {
  ALPHA_ACCESS_SECONDS,
  alphaAccessValid,
  alphaCookieDomain,
  alphaKey,
  alphaPasswordMatches,
  alphaReturnUrl,
  issueAlphaAccess,
} from './access.js';
import { alphaPage } from './page.js';

const ATTEMPT_WINDOW = 600;
/** Right or wrong: entries per address, plus a cap over all addresses against botnets. */
const ATTEMPTS_PER_ADDRESS = 20;
const ATTEMPTS_TOTAL = 1000;
const TICKET_SECONDS = 120;

/** One IPv6 household or server owns a whole /64, so its addresses count as one. */
export function attemptAddress(ip: string | undefined) {
  if (!ip) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail.split(':').filter(Boolean);
  const zeros = ip.includes('::') ? Array<string>(Math.max(0, 8 - left.length - right.length)) : [];
  return [...left, ...zeros.fill('0'), ...right].slice(0, 4).join(':');
}

/**
 * Whether a locked request is for a page, which leads to the password page, or for data. Browsers
 * say so themselves. The services that build link previews (WhatsApp, Signal, Telegram, Slack …)
 * send neither Sec-Fetch-Mode nor a useful Accept, so any other plain read of a page address counts
 * too; they find the preview on the password page. Files such as /robots.txt stay locked.
 */
function wantsPage(req: Request, path: string, repeatable: boolean) {
  if (req.get('rsc')) return false;
  const mode = req.get('sec-fetch-mode');
  if (mode) return mode === 'navigate';
  const accept = req.get('accept') ?? '';
  if (accept.includes('text/html')) return true;
  return (
    repeatable &&
    (!accept || accept.trim() === '*/*') &&
    !/^\/(?:api|_next|\.well-known)(?:\/|$)|^\/[^/]+\.[a-z]+$/i.test(path)
  );
}

/**
 * Password gate of the closed alpha. The gateway (infrastructure/deployment/Caddyfile) asks
 * `/api/alpha/check` before it forwards any locked request to web, API, support or Keycloak; an
 * answer other than 2xx goes to the visitor instead of the page. Hiding something in the browser
 * therefore opens nothing. BETA_GATE=off switches everything here off.
 */
export function alphaGate(
  env: Environment,
  redis: Pick<Redis, 'eval' | 'set' | 'getdel'>,
): express.Router {
  const router = express.Router();
  const on = env.BETA_GATE === 'on';
  const origins = [env.APP_ORIGIN, env.SUPPORT_ORIGIN, new URL(env.OIDC_ISSUER).origin];
  const secure = env.APP_ORIGIN.startsWith('https:');
  const cookieName = (secure ? '__Secure-' : '') + 'taleshelf_alpha';
  const domain = alphaCookieDomain(origins);
  const key = alphaKey(env.SESSION_ENCRYPTION_KEY, env.BETA_PASSWORD_HASH);
  const unlocked = (req: Request) =>
    !on ||
    alphaAccessValid(key, (req.cookies as Record<string, unknown> | undefined)?.[cookieName]);
  const unlock = (res: Response) =>
    res.cookie(cookieName, issueAlphaAccess(key), {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: ALPHA_ACCESS_SECONDS * 1000,
      ...(domain ? { domain } : {}),
    });
  const gateUrl = (next: string, error?: string) =>
    env.APP_ORIGIN +
    '/alpha?' +
    new URLSearchParams({ ...(error ? { error } : {}), next }).toString();
  const ticketKey = (ticket: string) =>
    'alpha-ticket:' + createHash('sha256').update(ticket).digest('base64url');

  router.use(['/alpha', '/api/alpha'], (_req, res, next) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-robots-tag', 'noindex, nofollow');
    next();
  });

  // Asked by the gateway only; X-Forwarded-* describe the visitor's request (Caddy sets them).
  router.get('/api/alpha/check', (req, res) => {
    if (unlocked(req)) return res.status(204).end();
    const uri = req.get('x-forwarded-uri') ?? '/';
    const repeatable = ['GET', 'HEAD'].includes(req.get('x-forwarded-method') ?? 'GET');
    // Pages always get a redirect: the native shells show their offline page for an error status.
    if (wantsPage(req, uri.split('?')[0]!, repeatable)) {
      const requested = `${secure ? 'https' : 'http'}://${req.get('x-forwarded-host') ?? ''}${uri}`;
      return res.redirect(303, gateUrl(alphaReturnUrl(repeatable ? requested : '/', origins)));
    }
    return res
      .status(401)
      .json({ code: 'ALPHA_LOCKED', message: 'Taleshelf ist noch in der geschlossenen Alpha.' });
  });

  router.get('/alpha', (req, res) => {
    const next = alphaReturnUrl(req.query.next, origins);
    if (unlocked(req)) return res.redirect(303, next);
    const nonce = randomBytes(16).toString('base64');
    const { error } = req.query;
    // form-action also covers the redirects after the form: Keycloak, support, Google sign-in.
    res.setHeader(
      'content-security-policy',
      `default-src 'none'; img-src 'self'; font-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action ${secure ? 'https:' : origins.join(' ')}; base-uri 'none'; frame-ancestors 'none'`,
    );
    // The browser only sends an Origin with the form if the policy allows it on the same site.
    res.setHeader('referrer-policy', 'same-origin');
    return res.type('html').send(
      alphaPage({
        locale: requestLocale(req),
        origin: env.APP_ORIGIN,
        next,
        nonce,
        error: error === 'wrong' || error === 'wait' ? error : undefined,
      }),
    );
  });

  router.post('/alpha', express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) => {
    const body = (req.body ?? {}) as { password?: unknown; next?: unknown };
    const next = alphaReturnUrl(body.next, origins);
    if (!on) return res.redirect(303, next);
    if (req.get('origin') !== env.APP_ORIGIN) return res.redirect(303, gateUrl(next));
    const attempts = (await redis
      .eval(
        "local r={} for i,k in ipairs(KEYS) do local n=redis.call('INCR',k) if n==1 then redis.call('EXPIRE',k,ARGV[1]) end r[i]=n end return r",
        2,
        'alpha-attempts:' + attemptAddress(req.ip),
        'alpha-attempts',
        ATTEMPT_WINDOW,
      )
      .catch(() => null)) as [number, number] | null;
    // Without Redis the limit cannot be kept, so nobody gets in.
    if (!attempts || attempts[0] > ATTEMPTS_PER_ADDRESS || attempts[1] > ATTEMPTS_TOTAL)
      return res.redirect(303, gateUrl(next, 'wait'));
    const { password } = body;
    if (
      typeof password !== 'string' ||
      password.length > 200 ||
      !(await alphaPasswordMatches(password.trim(), env.BETA_PASSWORD_HASH))
    )
      return res.redirect(303, gateUrl(next, 'wrong'));
    unlock(res);
    return res.redirect(303, next);
  });

  /**
   * The native apps sign in through the system browser, which does not share the app's cookies.
   * An unlocked app gets a one-time address that unlocks that browser as well.
   */
  router.post('/api/alpha/ticket', express.json({ limit: '8kb' }), async (req, res) => {
    if (!on) return res.json({ url: null });
    if (req.get('origin') !== env.APP_ORIGIN || !unlocked(req))
      return res.status(401).json({ code: 'ALPHA_LOCKED' });
    const next = alphaReturnUrl((req.body as { next?: unknown } | undefined)?.next, origins);
    const ticket = randomBytes(32).toString('base64url');
    const stored = await redis.set(ticketKey(ticket), '1', 'EX', TICKET_SECONDS).catch(() => null);
    if (!stored) return res.status(503).json({ url: null });
    return res.json({
      url: env.APP_ORIGIN + '/alpha/enter?' + new URLSearchParams({ ticket, next }).toString(),
    });
  });
  router.get('/alpha/enter', async (req, res) => {
    const next = alphaReturnUrl(req.query.next, origins);
    if (unlocked(req)) return res.redirect(303, next);
    const { ticket } = req.query;
    const valid =
      typeof ticket === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(ticket) &&
      (await redis.getdel(ticketKey(ticket)).catch(() => null));
    if (!valid) return res.redirect(303, gateUrl(next));
    unlock(res);
    return res.redirect(303, next);
  });
  return router;
}
