import 'reflect-metadata';
import { Module, Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Redis } from 'ioredis';
import { checkRedisWritable } from '@taleshelf/config';
import { PlatformModule, DB, CACHE, type PrismaClient } from './platform.js';
import { AuthModule } from './auth/auth.module.js';
import { SupportModule } from './support/support.module.js';
import { startApi } from './bootstrap.js';

@Controller('health')
class SupportHealth {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
  ) {}
  @Get('live') live() {
    return { status: 'ok', service: 'support-api' };
  }
  @Get('ready') async ready() {
    try {
      await Promise.all([this.db.$queryRaw`SELECT 1`, checkRedisWritable(this.redis)]);
      return { status: 'ready', service: 'support-api' };
    } catch {
      throw new ServiceUnavailableException('Dependencies unavailable');
    }
  }
}
@Module({ imports: [PlatformModule, AuthModule, SupportModule], controllers: [SupportHealth] })
class SupportApp {}
startApi(SupportApp).catch(() => {
  console.error('Support API startup failed. Check its configuration and dependencies.');
  process.exit(1);
});
