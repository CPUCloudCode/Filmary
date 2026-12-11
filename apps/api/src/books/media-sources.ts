import { Controller, Get, Inject, Injectable, NotFoundException, Param, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { BookContributionItem, MediaCard, MediaSources } from '@filmary/contracts';
import { mediaCard, mediaInclude } from '@filmary/metadata';
import { AuthService } from '../auth/auth.service.js';
import { requestLanguage } from '../i18n.js';
import { DB, type PrismaClient } from '../platform.js';
import { bookId } from './catalog.js';
import { BookContributionsService } from './contributions.js';
import { linkedBookIds, mediaId, sourceBooks } from './media-source-links.js';

@Injectable()
export class MediaSourcesService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  async sources(media: string, userId: string | null): Promise<MediaSources> {
    const exists = await this.db.media.count({ where: { id: mediaId(media) } });
    if (!exists) throw new NotFoundException('Titel nicht gefunden.');
    const [ids, last, own, pending] = await Promise.all([
      linkedBookIds(this.db, media),
      this.db.bookContribution.findFirst({
        where: { mediaId: media, status: 'APPROVED' },
        orderBy: { resolvedAt: 'desc' },
        select: { resolvedAt: true },
      }),
      userId
        ? this.db.bookContribution.findMany({
            where: {
              mediaId: media,
              authorId: userId,
              status: { in: ['PENDING', 'CHANGES_REQUESTED'] },
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true, status: true },
          })
        : [],
      this.db.bookContribution.count({ where: { mediaId: media, status: 'PENDING' } }),
    ]);
    return {
      books: await sourceBooks(this.db, ids),
      lastChangedAt: last?.resolvedAt?.toISOString() ?? null,
      own: own.map((row) => ({ id: row.id, status: row.status as BookContributionItem['status'] })),
      pending,
    };
  }
  /** Films and series based on a book. */
  async adaptations(work: string, language: string): Promise<{ items: MediaCard[] }> {
    const rows = await this.db.mediaBookSource.findMany({
      where: { workId: bookId(work) },
      include: { media: { include: mediaInclude(language) } },
      orderBy: [{ media: { releaseDate: 'asc' } }, { mediaId: 'asc' }],
      take: 24,
    });
    return { items: rows.map((row) => mediaCard(row.media)) };
  }
}

@ApiTags('Books')
@Controller()
export class MediaSourcesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(MediaSourcesService) private readonly sources: MediaSourcesService,
    @Inject(BookContributionsService) private readonly contributions: BookContributionsService,
  ) {}
  @Get('media-sources/:mediaId')
  @ApiOperation({ summary: 'Books a film or series is based on, with own open proposals' })
  async get(@Req() req: Request, @Param('mediaId') media: string) {
    const session = await this.auth.session(req).catch(() => null);
    return this.sources.sources(media, session?.userId ?? null);
  }
  @Get('media-sources/:mediaId/history')
  @ApiOperation({ summary: 'Published "based on" changes of a film or series' })
  history(@Param('mediaId') media: string) {
    return this.contributions.history({ mediaId: mediaId(media) });
  }
  @Get('books/:id/adaptations')
  @ApiOperation({ summary: 'Films and series based on a book' })
  adaptations(@Req() req: Request, @Param('id') id: string) {
    return this.sources.adaptations(id, requestLanguage(req));
  }
}
