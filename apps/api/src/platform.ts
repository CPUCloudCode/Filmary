import {
  Global,
  Module,
  Inject,
  Injectable,
  OnModuleDestroy,
  Catch,
  type ExceptionFilter,
  type ArgumentsHost,
} from '@nestjs/common';
import { parseEnvironment, SUPPORT_REDIS_PREFIX, type Environment } from '@taleshelf/config';
import { createDatabase, type PrismaClient } from '@taleshelf/database';
import { Redis } from 'ioredis';
import pino, { type Logger } from 'pino';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { publicError, redactedPath } from './http-errors.js';
export const ENV = Symbol('ENV');
export const DB = Symbol('DB');
export const CACHE = Symbol('CACHE');
export const METADATA_CACHE = Symbol('METADATA_CACHE');
export const LOG = Symbol('LOG');
export type { Environment, PrismaClient, Logger };
@Injectable()
class Connections implements OnModuleDestroy {
  constructor(
    @Inject(DB) private db: PrismaClient,
    @Inject(CACHE) private redis: Redis,
    @Inject(METADATA_CACHE) private metadata: Redis,
  ) {}
  async onModuleDestroy() {
    await Promise.allSettled([
      this.db.$disconnect(),
      this.redis.quit(),
      ...(this.metadata === this.redis ? [] : [this.metadata.quit()]),
    ]);
  }
}
@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: () => parseEnvironment(process.env) },
    {
      provide: DB,
      inject: [ENV],
      useFactory: (env: Environment) => createDatabase(env.DATABASE_URL),
    },
    {
      provide: CACHE,
      inject: [ENV, LOG],
      useFactory: (env: Environment, log: Logger) => {
        const redis = new Redis(env.REDIS_URL, {
          keyPrefix: env.AUTH_COOKIE_NAMESPACE === 'support' ? SUPPORT_REDIS_PREFIX : '',
          maxRetriesPerRequest: 1,
          connectTimeout: 5000,
          commandTimeout: 4000,
        });
        redis.on('error', () => log.warn('Session Redis unavailable'));
        return redis;
      },
    },
    {
      provide: METADATA_CACHE,
      inject: [ENV, CACHE, LOG],
      useFactory: (env: Environment, core: Redis, log: Logger) => {
        if (!env.CACHE_REDIS_URL) return core;
        const redis = new Redis(env.CACHE_REDIS_URL, {
          maxRetriesPerRequest: 1,
          connectTimeout: 5000,
          commandTimeout: 2000,
          enableOfflineQueue: false,
        });
        redis.on('error', () => log.warn('Metadata cache unavailable; using provider fallback'));
        return redis;
      },
    },
    {
      provide: LOG,
      useFactory: () =>
        pino({ level: 'info', redact: ['token', 'password', 'authorization', 'cookie'] }),
    },
    Connections,
  ],
  exports: [ENV, DB, CACHE, METADATA_CACHE, LOG],
})
export class PlatformModule {}
@Catch()
export class ErrorFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}
  catch(error: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const req = context.getRequest<Request>();
    const res = context.getResponse<Response>();
    const { status, message } = publicError(error);
    const requestId = res.getHeader('x-request-id') ?? randomUUID();
    if (status >= 500)
      this.logger.error(
        {
          requestId,
          method: req.method,
          path: redactedPath(req.path),
          errorType: error instanceof Error ? error.name : 'Unknown',
        },
        'Request failed',
      );
    res.status(status).json({
      statusCode: status,
      message,
      requestId,
    });
  }
}
