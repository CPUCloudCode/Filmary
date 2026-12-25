import { NestFactory } from '@nestjs/core';
import { HttpException, RequestMethod, type Type } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { createHash, randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { APP_VERSION } from '@taleshelf/contracts';
import { alphaGate } from './alpha/gate.js';
import { AuthService } from './auth/auth.service.js';
import { SessionWriteGuard } from './auth/session-write.guard.js';
import { publicError } from './http-errors.js';
import { ENV, CACHE, LOG, ErrorFilter, type Environment, type Logger } from './platform.js';
export async function startApi(module: Type<unknown>) {
  const app = await NestFactory.create(module, { bufferLogs: true, bodyParser: false });
  const env = app.get<Environment>(ENV);
  const redis = app.get<Redis>(CACHE);
  const logger = app.get<Logger>(LOG);
  const auth = app.get(AuthService);
  app.useGlobalGuards(new SessionWriteGuard(auth));
  app.useLogger({
    log: (message: unknown) => logger.info(String(message)),
    error: (message: unknown) => logger.error(String(message)),
    warn: (message: unknown) => logger.warn(String(message)),
  });
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  app.use(cookieParser());
  // Ahead of the rate limiter: the gateway asks once per request, visitors bring their own limit.
  if (env.AUTH_COOKIE_NAMESPACE === 'web') app.use(alphaGate(env, redis));
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('x-request-id', randomUUID());
    res.setHeader('cache-control', 'no-store');
    const machineEndpoint =
      env.AUTH_COOKIE_NAMESPACE === 'web' &&
      /^(?:\/api\/oauth\/(?:token|revoke)|\/api\/v1\/me\/(?:library|history)|\/\.well-known\/oauth-authorization-server)$/.test(
        req.path,
      );
    if (machineEndpoint) {
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-expose-headers', 'WWW-Authenticate, Retry-After');
      if (req.method === 'OPTIONS') {
        res.setHeader('access-control-allow-methods', 'GET, HEAD, POST, OPTIONS');
        res.setHeader('access-control-allow-headers', 'Authorization, Content-Type');
        res.setHeader('access-control-max-age', '600');
        return res.status(204).end();
      }
    }
    if (['GET', 'HEAD'].includes(req.method) && /^\/api\/health\/(?:live|ready)$/.test(req.path)) {
      if (
        (req.get('content-length') && req.get('content-length') !== '0') ||
        req.get('transfer-encoding')
      )
        return res.status(400).json({ message: 'Healthchecks erwarten keinen Anfrageinhalt.' });
      return next();
    }
    // Avatars and banners are cached immutably; they get their own, larger budget.
    const bucket =
      /^(?:\/api\/auth\/(?:login|callback|delete-login|staff-verify|backchannel|app\/exchange|security\/link|security\/providers)|\/internal\/identity\/trakt)(?:\/|$)/.test(
        req.path,
      )
        ? 'auth'
        : machineEndpoint || /^\/api\/oauth\/authorize$/.test(req.path)
          ? 'developer'
          : req.method === 'GET' && /^\/api\/users\/[0-9a-f-]{36}\/images\//.test(req.path)
            ? 'img'
            : 'api';
    const maximum = { auth: 60, img: 900, api: 300, developer: 120 }[bucket];
    // Signed-in people get their own budget (5 requests/s, enough for busy pages with many
    // parallel queries), so a shared address (household, campus, mobile carrier) does not
    // throttle everyone. An eight times larger per-address cap still bounds rotating cookies;
    // sign-in itself stays limited per address.
    const cookie: unknown = req.cookies?.[auth.cookieName];
    const session =
      bucket !== 'auth' &&
      !machineEndpoint &&
      typeof cookie === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(cookie)
        ? createHash('sha256').update(cookie).digest('base64url').slice(0, 24)
        : null;
    const limits = session
      ? [
          ['rate:s:' + session + ':' + bucket, maximum],
          ['rate:' + req.ip + ':' + bucket + ':all', maximum * 8],
        ]
      : [['rate:' + req.ip + ':' + bucket, maximum]];
    void redis
      .eval(
        "local r={} for i,k in ipairs(KEYS) do local n=redis.call('INCR',k) if n==1 then redis.call('EXPIRE',k,60) end r[i]=n end return r",
        limits.length,
        ...limits.map(([key]) => key as string),
      )
      .then((counts) => {
        const exceeded = (counts as number[]).some(
          (count, index) => Number(count) > (limits[index]![1] as number),
        );
        if (exceeded) {
          res.setHeader('retry-after', '60');
          res
            .status(429)
            .json(
              machineEndpoint
                ? { error: 'rate_limit_exceeded' }
                : { message: 'Zu viele Anfragen. Bitte kurz warten.' },
            );
        } else next();
      })
      .catch(() => res.status(503).json({ message: 'Sitzungsdienst nicht verfügbar.' }));
  });
  app.use(
    '/api/me/transfers/import',
    express.raw({ type: 'application/octet-stream', limit: '10mb' }),
  );
  // Profile images arrive as raw bytes (validated by header and size in the profile module).
  app.use(
    '/api/me/images',
    express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: '3mb' }),
  );
  // Community pictures likewise (only image bodies; JSON requests are unaffected).
  app.use(
    /^\/api\/community\/channels\/[a-z0-9_]+\/image$/,
    express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: '1mb' }),
  );
  app.use(
    /^\/api\/community\/channels\/[a-z0-9_]+\/banner$/,
    express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: '3mb' }),
  );
  // Support attachments (screenshots, PDFs, text logs); type and size are checked on upload.
  app.use(
    /^\/api\/support\/attachments$/,
    express.raw({
      type: ['image/webp', 'image/jpeg', 'image/png', 'application/pdf', 'text/plain'],
      limit: '5mb',
    }),
  );
  // Book covers uploaded for proposals (cropped and scaled in the browser).
  app.use(
    /^\/api\/books\/covers$/,
    express.raw({ type: ['image/webp', 'image/jpeg', 'image/png'], limit: '2mb' }),
  );
  // Up to 12,000 Unicode characters per review; keep the smaller budget on other routes.
  app.use('/api/reviews', express.json({ limit: '96kb' }));
  // Book change sets may contain descriptions (20,000 characters) in up to five translations.
  app.use('/api/books', express.json({ limit: '640kb' }));
  // A list proposal names up to 500 titles.
  app.use('/api/public-lists', express.json({ limit: '96kb' }));
  // A route has up to 40 steps with notes (200 characters) in five languages.
  app.use('/api/viewing-routes', express.json({ limit: '128kb' }));
  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ extended: false, limit: '24kb' }));
  // Nest's Express adapter wraps parser SyntaxErrors with their raw message. Map
  // them here first so malformed JSON never echoes submitted content back.
  app.use((error: unknown, _req: Request, _res: Response, next: NextFunction) => {
    const { status, message } = publicError(error);
    next(new HttpException(message, status, { cause: error }));
  });
  app.useGlobalFilters(new ErrorFilter(logger));
  app.setGlobalPrefix('api', {
    exclude: [
      { path: '.well-known/oauth-authorization-server', method: RequestMethod.ALL },
      { path: 'internal/identity/trakt/token', method: RequestMethod.POST },
      { path: 'internal/identity/trakt/userinfo', method: RequestMethod.GET },
    ],
  });
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Taleshelf API')
      .setDescription(
        'Same-origin BFF. Schreibzugriffe: Sitzung + Origin + X-CSRF-Token aus /auth/session.',
      )
      .setVersion(APP_VERSION)
      .addCookieAuth(env.APP_ORIGIN.startsWith('https:') ? '__Host-taleshelf' : 'taleshelf_session')
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document, {
    jsonDocumentUrl: 'api/openapi.json',
    swaggerOptions: { persistAuthorization: false },
  });
  app.enableShutdownHooks();
  await app.listen(env.PORT, '0.0.0.0');
  logger.info({ port: env.PORT }, 'Taleshelf API ready');
}
