import {
  Module,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Req,
  Res,
  Param,
  Query,
  Body,
  Inject,
  HttpCode,
  BadRequestException,
  NotFoundException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth, ApiConsumes } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  archiveAreas,
  bookIsbn,
  exportOptions,
  isLocale,
  tmdbLanguages,
  transferOptions,
  transferMergePolicy,
  visibility,
  type BookImportCandidate,
  type BookImportPayload,
} from '@taleshelf/contracts';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { DB, ENV, type PrismaClient, type Environment } from '../platform.js';
import { BooksModule } from '../books/books.module.js';
import { GoodreadsTransfers } from './goodreads.js';

/** A preview decision: skip the row, or match it to this TMDB title. */
const skipDecision = z.object({ skip: z.literal(true) }).strict();
const matchDecision = z
  .object({
    tmdbId: z.string().regex(/^[1-9]\d{0,10}$/),
    /** Netflix "Title: Subtitle": the show behind it instead of a film. */
    type: z.enum(['MOVIE', 'TV']).optional(),
  })
  .strict();
const bookCandidateDecision = z.object({ bookCandidate: z.number().int().min(0).max(19) }).strict();
const bookIdDecision = z.object({ bookId: z.uuid() }).strict();
const bookIsbnDecision = z.object({ bookIsbn }).strict();
const decision = z.union([
  skipDecision,
  matchDecision,
  bookCandidateDecision,
  bookIdDecision,
  bookIsbnDecision,
]);
const rowDecision = z.union([
  skipDecision.extend({ rowId: z.uuid() }).strict(),
  matchDecision.extend({ rowId: z.uuid() }).strict(),
  bookCandidateDecision.extend({ rowId: z.uuid() }).strict(),
  bookIdDecision.extend({ rowId: z.uuid() }).strict(),
  bookIsbnDecision.extend({ rowId: z.uuid() }).strict(),
]);

const active = ['QUEUED', 'MATCHING', 'PREVIEW', 'IMPORTING', 'UNDOING'];
const summary = {
  total: 0,
  ready: 0,
  review: 0,
  skipped: 0,
  applied: 0,
  processed: 0,
  warnings: [],
};
const select = {
  id: true,
  kind: true,
  status: true,
  filename: true,
  summary: true,
  error: true,
  createdAt: true,
  expiresAt: true,
  options: true,
} as const;
function toTransfer<T extends { options: unknown }>(row: T) {
  const { options, ...data } = row;
  const value =
    typeof options === 'object' && options && 'visibility' in options
      ? options.visibility
      : undefined;
  const parsed = transferOptions.shape.visibility.safeParse(value);
  const merge = transferOptions.shape.mergePolicy.safeParse(
    typeof options === 'object' && options && 'mergePolicy' in options
      ? options.mergePolicy
      : undefined,
  );
  // Exports have no source; the schema default must not turn them into Letterboxd imports.
  const source =
    typeof options === 'object' && options && 'source' in options
      ? transferOptions.shape.source.safeParse(options.source)
      : { success: false as const };
  return {
    ...data,
    visibility: parsed.success ? parsed.data : 'PRIVATE',
    mergePolicy: merge.success ? merge.data : 'KEEP',
    source: source.success ? source.data : null,
  };
}
function id(value: string) {
  if (!z.uuid().safeParse(value).success) throw new BadRequestException('Ungültige ID.');
  return value;
}
/** Creates an import or export job (rate limit: ten per hour, one open transfer). */
export async function createTransfer(
  db: PrismaClient,
  userId: string,
  kind: string,
  filename: string,
  options: object,
  upload: Uint8Array | null,
  fingerprint: string,
) {
  try {
    return await db.$transaction(async (tx) => {
      // Expiry must not leave the partial unique index occupied until the next sweep.
      await tx.dataTransfer.deleteMany({ where: { userId, expiresAt: { lte: new Date() } } });
      const recent = await tx.dataTransfer.count({
        where: { userId, createdAt: { gt: new Date(Date.now() - 3600000) } },
      });
      if (recent >= 10) throw new ConflictException('Maximal zehn Übertragungen pro Stunde.');
      // Imports search TMDB in the interface language first (suggestions in that language).
      const owner =
        kind === 'IMPORT'
          ? await tx.user.findUnique({ where: { id: userId }, select: { locale: true } })
          : null;
      return toTransfer(
        await tx.dataTransfer.create({
          data: {
            userId,
            kind,
            filename,
            options:
              owner && isLocale(owner.locale)
                ? { ...options, language: tmdbLanguages[owner.locale] }
                : options,
            upload: upload ? new Uint8Array(upload) : null,
            fingerprint,
            summary,
            expiresAt: new Date(Date.now() + 7 * 86400000),
          },
          select,
        }),
      );
    });
  } catch (error) {
    if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002')
      throw new ConflictException(
        'Eine Übertragung ist noch offen. Bitte abschließen oder abbrechen.',
      );
    throw error;
  }
}
@ApiTags('Data transfers')
@ApiCookieAuth()
@Controller('me/transfers')
class TransfersController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(ENV) private readonly env: Environment,
  ) {}

  private async owned(req: Request, transferId: string) {
    const session = await this.auth.require(req);
    const row = await this.db.dataTransfer.findFirst({
      where: { id: id(transferId), userId: session.userId, expiresAt: { gt: new Date() } },
    });
    if (!row) throw new NotFoundException('Übertragung nicht gefunden oder abgelaufen.');
    return row;
  }
  @Get() async list(@Req() req: Request) {
    const session = await this.auth.require(req);
    const items = await this.db.dataTransfer.findMany({
      where: { userId: session.userId, expiresAt: { gt: new Date() } },
      select,
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return { items: items.map(toTransfer) };
  }
  @Post('export') @HttpCode(202) async export(@Req() req: Request, @Body() input: unknown) {
    const session = await this.auth.require(req);
    const options = exportOptions.safeParse(input === undefined ? {} : input);
    if (!options.success) throw new BadRequestException('Ungültige Exportauswahl.');
    const suffix = options.data.format === 'archive' ? 'export' : options.data.format;
    return createTransfer(
      this.db,
      session.userId,
      'EXPORT',
      `taleshelf-${suffix}.zip`,
      options.data,
      null,
      '',
    );
  }
  @Post('import')
  @HttpCode(202)
  @ApiConsumes('application/octet-stream')
  async upload(@Req() req: Request) {
    const session = await this.auth.require(req);
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || !body.length || body.length > 10 * 1024 * 1024)
      throw new BadRequestException('Bitte eine Datei bis 10 MB hochladen.');
    const filename = z
      .string()
      .min(1)
      .max(160)
      .regex(/^[^/\\]+\.(zip|csv|xlsx|json)$/i)
      .refine((name) =>
        [...name].every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127),
      )
      .safeParse(req.query.filename);
    let input: unknown;
    try {
      input = JSON.parse(typeof req.query.options === 'string' ? req.query.options : '{}');
    } catch {
      throw new BadRequestException('Ungültige Importoptionen.');
    }
    // autoConfirm is reserved for server-side syncs; an upload always ends in a preview.
    // language is taken from the account in createTransfer.
    const options = transferOptions
      .omit({ autoConfirm: true, language: true })
      .strict()
      .safeParse(input);
    if (!filename.success || !options.success)
      throw new BadRequestException('Dateiname oder Importoptionen ungültig.');
    if (options.data.source === 'goodreads') {
      if (!/\.csv$/i.test(filename.data))
        throw new BadRequestException('Bitte den Goodreads-CSV-Export hochladen.');
    } else if (!this.env.TMDB_ACCESS_TOKEN) {
      throw new ServiceUnavailableException(
        'TMDB ist nicht konfiguriert. Der Import benötigt echte Metadaten.',
      );
    }
    const fingerprint = createHash('sha256')
      .update(body)
      .update(JSON.stringify(options.data))
      .digest('hex');
    const duplicate = await this.db.dataTransfer.findFirst({
      where: {
        userId: session.userId,
        fingerprint,
        status: { in: active },
        expiresAt: { gt: new Date() },
      },
      select,
    });
    if (duplicate) return toTransfer(duplicate);
    return createTransfer(
      this.db,
      session.userId,
      'IMPORT',
      filename.data,
      options.data,
      new Uint8Array(body),
      fingerprint,
    );
  }
  @Get(':id/rows') async rows(
    @Req() req: Request,
    @Param('id') transferId: string,
    @Query('page') pageValue: unknown,
    @Query('filter') filterValue: unknown,
  ) {
    const job = await this.owned(req, transferId);
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .safeParse(pageValue ?? 1);
    const filter = z.enum(['all', 'review', 'ready']).safeParse(filterValue ?? 'all');
    if (!page.success || !filter.success) throw new BadRequestException('Ungültige Seite.');
    const where = {
      transferId,
      ...(filter.data === 'all' ? {} : { status: filter.data === 'review' ? 'REVIEW' : 'READY' }),
    };
    const [items, total] = await Promise.all([
      this.db.importRow.findMany({
        where,
        orderBy: { position: 'asc' },
        skip: (page.data - 1) * 50,
        take: 50,
        select: {
          id: true,
          position: true,
          payload: true,
          status: true,
          candidates: true,
          message: true,
          mediaId: true,
        },
      }),
      this.db.importRow.count({ where }),
    ]);
    if (toTransfer(job).source === 'goodreads') {
      const entries = await this.db.bookEntry.findMany({
        where: {
          userId: job.userId,
          workId: {
            in: items.flatMap((row) => {
              const workId = (row.payload as unknown as BookImportPayload).workId;
              return workId ? [workId] : [];
            }),
          },
        },
        select: { workId: true, status: true, rating: true },
      });
      const byWork = new Map(entries.map(({ workId, ...entry }) => [workId, entry]));
      return {
        items: items.map((row) => ({
          id: row.id,
          position: row.position,
          payload: row.payload,
          status: row.status,
          candidates: row.candidates,
          message: row.message,
          kind: 'book',
          existingEntry:
            byWork.get((row.payload as unknown as BookImportPayload).workId ?? '') ?? null,
        })),
        total,
        page: page.data,
      };
    }
    const entries = await this.db.userMediaEntry.findMany({
      where: {
        userId: job.userId,
        mediaId: { in: items.flatMap((row) => (row.mediaId ? [row.mediaId] : [])) },
      },
      select: { mediaId: true, status: true, rating: true },
    });
    const byMedia = new Map(entries.map(({ mediaId, ...entry }) => [mediaId, entry]));
    return {
      items: items.map(({ mediaId, ...row }) => ({
        ...row,
        existingEntry: mediaId ? (byMedia.get(mediaId) ?? null) : null,
      })),
      total,
      page: page.data,
    };
  }
  /** Archive restore items beyond titles, with their outcome after import or undo. */
  @Get(':id/extras') async extras(@Req() req: Request, @Param('id') transferId: string) {
    await this.owned(req, transferId);
    const rows = await this.db.importExtra.findMany({
      where: { transferId },
      orderBy: { position: 'asc' },
      take: 1000,
      select: { id: true, area: true, kind: true, payload: true, status: true, message: true },
    });
    return {
      items: rows.map(({ payload, ...row }) => ({
        ...row,
        label: String((payload as Record<string, unknown>).label ?? '').slice(0, 200),
      })),
    };
  }
  @Patch(':id/rows/:rowId') async resolve(
    @Req() req: Request,
    @Param('id') transferId: string,
    @Param('rowId') rowId: string,
    @Body() body: unknown,
  ) {
    const input = decision.safeParse(body);
    if (!input.success)
      throw new BadRequestException('Bitte einen Titel auswählen oder überspringen.');
    return this.decide(req, transferId, [{ ...input.data, rowId }]);
  }
  /**
   * Several decisions from the preview at once: matching runs again once for all chosen titles
   * instead of after every single choice.
   */
  @Patch(':id/rows') async resolveMany(
    @Req() req: Request,
    @Param('id') transferId: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        decisions: z.array(rowDecision).min(1).max(500),
      })
      .strict()
      .safeParse(body);
    if (!input.success) throw new BadRequestException('Ungültige Zuordnungen.');
    const ids = input.data.decisions.map((item) => item.rowId);
    if (new Set(ids).size !== ids.length)
      throw new BadRequestException('Jede Zeile nur einmal entscheiden.');
    return this.decide(req, transferId, input.data.decisions);
  }
  private async decide(req: Request, transferId: string, decisions: z.infer<typeof rowDecision>[]) {
    const job = await this.owned(req, transferId);
    return this.db.$transaction(async (tx) => {
      // Back through the worker even for skips alone: it matches the chosen titles again and
      // recounts the preview summary.
      const claimed = await tx.dataTransfer.updateMany({
        where: { id: job.id, status: 'PREVIEW' },
        data: { status: 'MATCHING' },
      });
      if (!claimed.count) throw new ConflictException('Vorschau wird gerade verarbeitet.');
      const rows = await tx.importRow.findMany({
        where: {
          id: { in: decisions.map((item) => id(item.rowId)) },
          transferId,
          status: { in: ['REVIEW', 'READY', 'SKIPPED'] },
        },
      });
      if (rows.length !== decisions.length) throw new NotFoundException('Zeile nicht gefunden.');
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const item of decisions) {
        const row = byId.get(item.rowId)!;
        const payload = row.payload as Record<string, unknown>;
        if (toTransfer(job).source === 'goodreads' && !('skip' in item)) {
          const candidates = row.candidates as unknown as BookImportCandidate[];
          const choice =
            'bookCandidate' in item
              ? { candidate: candidates[item.bookCandidate] }
              : 'bookId' in item
                ? { workId: item.bookId }
                : 'bookIsbn' in item
                  ? { isbn: item.bookIsbn }
                  : null;
          if (!choice || ('candidate' in choice && !choice.candidate))
            throw new BadRequestException(
              'Bitte ein Buch auswählen oder eine gültige ISBN eingeben.',
            );
          await tx.importRow.update({
            where: { id: row.id },
            data: {
              payload: {
                ...payload,
                choice,
              } as unknown as import('@taleshelf/database').Prisma.InputJsonValue,
              status: 'PENDING',
              message: null,
            },
          });
          continue;
        }
        if (!('skip' in item) && !('tmdbId' in item))
          throw new BadRequestException('Bitte TMDB-Titel auswählen.');
        const type = 'type' in item ? item.type : undefined;
        if (type && type !== payload.type && !payload.alternative)
          throw new BadRequestException(
            'Der Typ kann nur bei mehrdeutigen Netflix-Titeln wechseln.',
          );
        await tx.importRow.update({
          where: { id: row.id },
          data:
            'skip' in item
              ? { status: 'SKIPPED', message: 'Manuell übersprungen.' }
              : {
                  payload: { ...payload, tmdbId: item.tmdbId, ...(type ? { type } : {}) },
                  status: 'PENDING',
                  mediaId: null,
                  message: null,
                },
        });
      }
      return { ok: true };
    });
  }
  @Post(':id/confirm') @HttpCode(202) async confirm(
    @Req() req: Request,
    @Param('id') transferId: string,
    @Body() body: unknown,
  ) {
    const job = await this.owned(req, transferId);
    const parsed = z
      .object({
        skipUnresolved: z.boolean().default(false),
        visibility: visibility.optional(),
        mergePolicy: transferMergePolicy.optional(),
        /** Archive restore: areas beyond the film/TV library to restore (default: all). */
        areas: z.array(z.enum(archiveAreas)).max(archiveAreas.length).optional(),
        /** Matched titles taken out in the final overview. */
        exclude: z.array(z.uuid()).max(5000).optional(),
      })
      .strict()
      .safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException('Ungültige Bestätigung.');
    const areas: readonly string[] = parsed.data.areas ?? archiveAreas;
    return this.db.$transaction(async (tx) => {
      const claimed = await tx.dataTransfer.updateMany({
        where: { id: job.id, status: 'PREVIEW' },
        data: {
          status: 'IMPORTING',
          options: {
            ...(job.options as object),
            visibility: parsed.data.visibility ?? toTransfer(job).visibility,
            mergePolicy: parsed.data.mergePolicy ?? toTransfer(job).mergePolicy,
          },
        },
      });
      if (!claimed.count) throw new ConflictException('Import ist nicht zur Bestätigung bereit.');
      const pending = await tx.importRow.count({
        where: { transferId, status: { in: ['PENDING', 'REVIEW'] } },
      });
      if (pending && !parsed.data.skipUnresolved)
        throw new ConflictException(
          'Offene Zuordnungen bitte prüfen oder ausdrücklich überspringen.',
        );
      if (parsed.data.exclude?.length)
        await tx.importRow.updateMany({
          where: { transferId, status: 'READY', id: { in: parsed.data.exclude } },
          data: { status: 'SKIPPED', message: 'Vor dem Import abgewählt.' },
        });
      await tx.importExtra.updateMany({
        where: { transferId, status: 'PENDING', area: { notIn: [...areas] } },
        data: { status: 'SKIPPED', message: 'Nicht zur Wiederherstellung ausgewählt.' },
      });
      if (
        !(await tx.importRow.count({ where: { transferId, status: 'READY' } })) &&
        !(await tx.importExtra.count({ where: { transferId, status: 'PENDING' } }))
      )
        throw new ConflictException('Keine zugeordneten Titel vorhanden.');
      await tx.importRow.updateMany({
        where: { transferId, status: { in: ['PENDING', 'REVIEW'] } },
        data: { status: 'SKIPPED', message: 'Bei Bestätigung übersprungen.' },
      });
      await tx.auditEvent.create({ data: { userId: job.userId, action: 'data.import.confirmed' } });
      return { ok: true };
    });
  }
  @Post(':id/retry') @HttpCode(202) async retry(
    @Req() req: Request,
    @Param('id') transferId: string,
  ) {
    const job = await this.owned(req, transferId);
    const resume = (job.summary as Record<string, unknown>).resume;
    if (
      job.status !== 'FAILED' ||
      !['QUEUED', 'MATCHING', 'IMPORTING', 'UNDOING'].includes(String(resume))
    )
      throw new ConflictException('Diese Übertragung kann nicht fortgesetzt werden.');
    try {
      await this.db.dataTransfer.updateMany({
        where: { id: job.id, status: 'FAILED' },
        data: { status: String(resume), error: null },
      });
    } catch {
      throw new ConflictException('Eine andere Übertragung ist noch offen.');
    }
    return { ok: true };
  }
  @Post(':id/undo') @HttpCode(202) async undo(
    @Req() req: Request,
    @Param('id') transferId: string,
  ) {
    const job = await this.owned(req, transferId);
    if (job.kind !== 'IMPORT')
      throw new ConflictException('Nur Importe können zurückgenommen werden.');
    try {
      const result = await this.db.dataTransfer.updateMany({
        where: { id: job.id, status: { in: ['COMPLETED', 'FAILED', 'CANCELLED'] } },
        data: { status: 'UNDOING', error: null },
      });
      if (!result.count) throw new Error();
    } catch {
      throw new ConflictException('Import kann gerade nicht zurückgenommen werden.');
    }
    return { ok: true };
  }
  @Delete(':id') @HttpCode(204) async cancel(@Req() req: Request, @Param('id') transferId: string) {
    const job = await this.owned(req, transferId);
    // Already committed rows remain visible; the separate undo action reverses them.
    await this.db.dataTransfer.updateMany({
      where: {
        id: job.id,
        status: { in: ['QUEUED', 'MATCHING', 'PREVIEW', 'IMPORTING', 'FAILED'] },
      },
      data: { status: 'CANCELLED', upload: null },
    });
  }
  @Get(':id/download') async download(
    @Req() req: Request,
    @Param('id') transferId: string,
    @Res() res: Response,
  ) {
    const job = await this.owned(req, transferId);
    if (job.kind !== 'EXPORT' || job.status !== 'COMPLETED' || !job.download)
      throw new NotFoundException('Export ist noch nicht bereit.');
    res.attachment(job.filename);
    res.setHeader('content-type', 'application/zip');
    return res.send(Buffer.from(job.download));
  }
}
@Module({
  imports: [AuthModule, BooksModule],
  controllers: [TransfersController],
  providers: [GoodreadsTransfers],
})
export class TransfersModule {}
