import 'reflect-metadata';
import { startApi } from './bootstrap.js';
import { Module, Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Redis } from 'ioredis';
import { checkRedisWritable } from '@taleshelf/config';
import { PlatformModule, DB, CACHE, type PrismaClient } from './platform.js';
import { AuthModule } from './auth/auth.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { LibraryModule } from './library/library.module.js';
import { TrackingModule } from './tracking/tracking.module.js';
import { FavoritesModule } from './favorites/favorites.module.js';
import { ShelfModule } from './shelf/shelf.module.js';
import { UsersModule } from './users/users.module.js';
import { ListsModule } from './lists/lists.module.js';
import { ActivityModule } from './activity/activity.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { CommunityModule } from './community/community.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { LegalModule } from './legal/legal.module.js';
import { AppsModule } from './apps/apps.module.js';
import { TransfersModule } from './transfers/transfers.module.js';
import { TraktModule } from './trakt/trakt.module.js';
import { WatchToolsModule } from './watch-tools/watch-tools.module.js';
import { ViewingRoutesModule } from './viewing-routes/viewing-routes.module.js';
import { PublicListsModule } from './public-lists/public-lists.module.js';
import { StreamingModule } from './streaming/streaming.module.js';
import { AccountModule } from './account/account.module.js';
import { CalendarModule } from './calendar/calendar.module.js';
import { SupportBridgeModule } from './support/bridge.module.js';
import { BooksModule } from './books/books.module.js';
import { TmdbModule } from './tmdb/tmdb.module.js';
import { YearReviewModule } from './year-review/year-review.module.js';
import { ShareModule } from './share/share.module.js';
import { ForYouModule } from './for-you/for-you.module.js';
import { PersonRatingsModule } from './people/person-ratings.module.js';
import { PartiesModule } from './parties/parties.module.js';
import { PartyCostsModule } from './parties/costs.module.js';
import { CirclesModule } from './circles/circles.module.js';
import { DeveloperModule } from './developer/developer.module.js';
import { VerificationModule } from './verification/verification.module.js';
import { QuickSearchModule } from './search/quick-search.module.js';
@Controller('health')
class HealthController {
  constructor(
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CACHE) private readonly redis: Redis,
  ) {}
  @Get('live') live() {
    return { status: 'ok' };
  }
  @Get('ready') async ready() {
    try {
      await Promise.all([this.db.$queryRaw`SELECT 1`, checkRedisWritable(this.redis)]);
      return { status: 'ready', database: 'up', redis: 'up' };
    } catch {
      throw new ServiceUnavailableException('Dependencies unavailable');
    }
  }
}
@Module({
  imports: [
    PlatformModule,
    AuthModule,
    ProfileModule,
    CatalogModule,
    LibraryModule,
    TrackingModule,
    FavoritesModule,
    ShelfModule,
    UsersModule,
    ListsModule,
    ActivityModule,
    ReviewsModule,
    CommunityModule,
    AnalyticsModule,
    LegalModule,
    AppsModule,
    TransfersModule,
    TraktModule,
    WatchToolsModule,
    ViewingRoutesModule,
    PublicListsModule,
    StreamingModule,
    AccountModule,
    CalendarModule,
    SupportBridgeModule,
    BooksModule,
    TmdbModule,
    YearReviewModule,
    ShareModule,
    ForYouModule,
    PersonRatingsModule,
    PartiesModule,
    PartyCostsModule,
    CirclesModule,
    DeveloperModule,
    VerificationModule,
    QuickSearchModule,
  ],
  controllers: [HealthController],
})
class AppModule {}

startApi(AppModule).catch(() => {
  console.error(
    'API startup failed. Check required environment variables and dependency availability.',
  );
  process.exit(1);
});
