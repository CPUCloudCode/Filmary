import {
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { type Observable, tap } from 'rxjs';
import type { Request } from 'express';
import { StatsCache } from './stats-cache.js';
import { AuthService } from '../auth/auth.service.js';

/** Writes that can change a user's statistics; the refresh itself is debounced and skipped
 * when the snapshots are already current. */
const STATS_WRITES = /^\/api\/(library|tracking|me|reviews|transfers)(\/|$)/;

@Injectable()
export class StatsRefreshInterceptor implements NestInterceptor {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(StatsCache) private readonly cache: StatsCache,
  ) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !STATS_WRITES.test(req.originalUrl))
      return next.handle();
    return next.handle().pipe(
      tap(() => {
        void this.auth
          .session(req)
          .then((session) => session && this.cache.schedule(session.userId))
          .catch(() => undefined);
      }),
    );
  }
}
