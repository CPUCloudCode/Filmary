import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiConsumes, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { BOOK_COVER_UPLOAD, BOOK_COVER_UPLOAD_PATH } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { AuthService } from '../auth/auth.service.js';
import { DB, type PrismaClient } from '../platform.js';
import { imageInfo } from '../profile/image.js';
import { assertCanPublish } from '../users/sanctions.js';

const coverId = z.uuid();
const typeError = 'Bitte lade ein WebP-, JPEG- oder PNG-Bild hoch.';

/**
 * Covers uploaded for book proposals. The browser crops to 2:3 and scales down first. An upload
 * stays private (uploader and moderation) until a proposal using it is published; then it is
 * public and cached for good (the bytes never change under an id).
 */
@ApiTags('Books')
@ApiCookieAuth()
@Controller('books/covers')
export class BookCoversController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
  ) {}

  @Post()
  @HttpCode(201)
  @ApiConsumes('image/webp', 'image/jpeg', 'image/png')
  @ApiOperation({
    summary: 'Upload a cover, character or author picture (raw image body); returns its URL',
  })
  async upload(@Req() req: Request) {
    const session = await this.auth.require(req);
    await assertCanPublish(this.db, session.userId);
    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0) throw new BadRequestException(typeError);
    if (data.length > BOOK_COVER_UPLOAD.bytes)
      throw new PayloadTooLargeException('Das Bild ist zu groß.');
    const info = imageInfo(data);
    if (!info || info.mime !== req.get('content-type')) throw new BadRequestException(typeError);
    const { min, max } = BOOK_COVER_UPLOAD;
    if (info.width < min || info.height < min || info.width > max || info.height > max)
      throw new BadRequestException('Das Bild hat ungeeignete Abmessungen.');
    const userId = session.userId;
    const kind =
      req.query.kind === 'character'
        ? 'CHARACTER'
        : req.query.kind === 'author'
          ? 'AUTHOR'
          : 'COVER';
    const row = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'book-cover:' + userId}, 0))`;
      const recent = await tx.bookCoverUpload.count({
        where: { uploaderId: userId, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
      });
      if (recent >= BOOK_COVER_UPLOAD.perDay)
        throw new HttpException(
          'Heute wurden schon viele Cover hochgeladen. Bitte morgen erneut.',
          429,
        );
      await this.cleanup(tx, userId);
      const cover = await tx.bookCoverUpload.create({
        data: {
          uploaderId: userId,
          kind,
          mime: info.mime,
          width: info.width,
          height: info.height,
          data: new Uint8Array(data),
        },
        select: { id: true },
      });
      await tx.auditEvent.create({ data: { userId, action: 'books.cover.upload' } });
      return cover;
    });
    return { id: row.id, url: BOOK_COVER_UPLOAD_PATH + row.id };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Cover bytes; unpublished ones only for the uploader and moderation' })
  async image(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    if (!coverId.safeParse(id).success) throw new NotFoundException();
    const row = await this.db.bookCoverUpload.findUnique({
      where: { id },
      select: { mime: true, data: true, published: true, uploaderId: true },
    });
    if (!row) throw new NotFoundException();
    if (!row.published) {
      const session = await this.auth.session(req);
      const moderator = session?.roles.some((role) => role === 'admin' || role === 'moderator');
      if (!session || (session.userId !== row.uploaderId && !moderator))
        throw new NotFoundException();
    }
    res.setHeader('content-type', row.mime);
    res.setHeader(
      'cache-control',
      row.published ? 'public, max-age=31536000, immutable' : 'private, no-store',
    );
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('content-disposition', 'inline');
    res.setHeader('x-content-type-options', 'nosniff');
    // The staff panel (same site, other origin) shows proposal pictures for review.
    res.setHeader('cross-origin-resource-policy', 'same-site');
    res.end(Buffer.from(row.data));
  }

  /** Own unpublished uploads older than 30 days that no open proposal uses any more. */
  private async cleanup(tx: Prisma.TransactionClient, userId: string) {
    await tx.$executeRaw`
      DELETE FROM "BookCoverUpload" c
      WHERE c."uploaderId" = ${userId}::uuid AND NOT c.published
        AND c."createdAt" < now() - interval '30 days'
        AND NOT EXISTS (
          SELECT 1 FROM "BookContribution" b
          WHERE b.status IN ('DRAFT', 'PENDING', 'CHANGES_REQUESTED')
            AND strpos(b.payload::text, c.id::text) > 0)`;
  }
}
