import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SpoilersModule } from '../spoilers/spoilers.module.js';
import { CommunityService } from './community.service.js';
import { ChannelsController } from './channels.controller.js';
import { MembershipController } from './membership.controller.js';
import { PostsController } from './posts.controller.js';
import { CommentsController } from './comments.controller.js';
import { ModerationController } from './moderation.controller.js';

@Module({
  imports: [AuthModule, CatalogModule, NotificationsModule, SpoilersModule],
  controllers: [
    ChannelsController,
    MembershipController,
    PostsController,
    CommentsController,
    ModerationController,
  ],
  providers: [CommunityService],
  exports: [CommunityService],
})
export class CommunityModule {}
