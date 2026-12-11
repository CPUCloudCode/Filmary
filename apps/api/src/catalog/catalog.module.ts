import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SpoilersModule } from '../spoilers/spoilers.module.js';
import { CatalogService } from './catalog.service.js';
import { CatalogCommunityService } from './catalog-community.service.js';
import { CatalogController } from './catalog.controller.js';
import { PeopleController } from './people.controller.js';
import { RefsController } from './refs.controller.js';

@Module({
  imports: [AuthModule, SpoilersModule],
  providers: [CatalogService, CatalogCommunityService],
  controllers: [CatalogController, PeopleController, RefsController],
  exports: [CatalogService],
})
export class CatalogModule {}

export { CatalogService } from './catalog.service.js';
