import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { StatsCache } from './stats-cache.js';
import { AuthModule } from '../auth/auth.module.js';
import { TrackingModule } from '../tracking/tracking.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { ListsModule } from '../lists/lists.module.js';
import { LibraryService } from './library.service.js';
import { LibraryStatsService } from './library-stats.service.js';
import { LibraryController } from './library.controller.js';
import { StatsRefreshInterceptor } from './stats-refresh.interceptor.js';

@Module({
  imports: [AuthModule, CatalogModule, TrackingModule, ListsModule],
  controllers: [LibraryController],
  providers: [
    LibraryService,
    LibraryStatsService,
    StatsCache,
    { provide: APP_INTERCEPTOR, useClass: StatsRefreshInterceptor },
  ],
  exports: [LibraryService, StatsCache],
})
export class LibraryModule {}

export { LibraryService } from './library.service.js';
