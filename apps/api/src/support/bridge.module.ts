import { Body, Controller, Get, Inject, Module, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { publicFaqQuery } from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { parse, SupportService } from './support.service.js';
import { profileRecognition } from './recognition.js';
import { ReleasesController } from './releases.controller.js';

/**
 * Main Taleshelf exposes public roadmap/FAQ, privacy-checked profile recognition and the
 * profile report, so members can report a profile without leaving the app.
 */
@Controller('support')
class SupportReadController {
  constructor(@Inject(SupportService) private readonly support: SupportService) {}
  @Get('faqs') async faqs(@Query() query: unknown) {
    return this.support.publicFaqs(parse(publicFaqQuery, query).locale);
  }
  @Get('roadmap') async roadmap() {
    return this.support.db.roadmapItem.findMany({
      where: { published: true },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
  }
  @Post('reports/users/:username') async reportUser(
    @Req() req: Request,
    @Param('username') username: string,
    @Body() body: unknown,
  ) {
    return this.support.reportUser(await this.support.auth.require(req), username, body);
  }
  @Get('recognition/:username') recognition(
    @Req() req: Request,
    @Param('username') username: string,
  ) {
    return profileRecognition(this.support, req, username);
  }
}
@Module({
  imports: [AuthModule],
  providers: [SupportService],
  controllers: [SupportReadController, ReleasesController],
})
export class SupportBridgeModule {}
