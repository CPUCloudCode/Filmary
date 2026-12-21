import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_ATTACHMENTS_PER_TICKET,
  SUPPORT_PENDING_ATTACHMENTS,
  supportAttachmentQuery,
  supportAttachmentTypes,
  type SupportAttachment,
  type SupportAttachmentType,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import { inflateSync } from 'node:zlib';
import { imageInfo } from '../profile/image.js';
import { attachmentSelect, toAttachment } from './attachment-format.js';
import { parse, SupportService, uuid } from './support.service.js';

const typeError = 'Erlaubt sind Bilder (PNG, JPEG, WebP), PDF und Textdateien.';
const extensions: Record<SupportAttachmentType, string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
  // No .csv: spreadsheet apps would evaluate formulas in it; such files are kept as .txt.
  'text/plain': ['txt', 'log', 'text', 'json', 'md'],
};
const pdfError =
  'Diese PDF-Datei enthält aktive Inhalte (Skripte, eingebettete Dateien, Formulare) oder lässt sich nicht sicher prüfen. Bitte als Bild hochladen oder neu als PDF drucken.';

// Names that run code, open programs or carry files; /Encrypt hides everything else.
const activeNames = new Set([
  'JavaScript',
  'JS',
  'Launch',
  'EmbeddedFile',
  'EmbeddedFiles',
  'RichMedia',
  'XFA',
  'SubmitForm',
  'ImportData',
  'GoToE',
  'GoToR',
  'Encrypt',
]);
const imageCodecs = new Set([
  'DCTDecode',
  'DCT',
  'JPXDecode',
  'CCITTFaxDecode',
  'CCF',
  'JBIG2Decode',
]);
const PDF_INFLATE_BUDGET = 64 * 1024 * 1024;
const PDF_MAX_STREAMS = 20000;
/** PDF names with `#xx` escapes resolved (`/J#61vaScript` is `/JavaScript`). */
const pdfNames = (text: string) =>
  (text.match(/\/[^\s/<>[\]()%{}]+/g) ?? []).map((name) =>
    name
      .slice(1)
      .replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))),
  );
const hasActiveName = (text: string) => pdfNames(text).some((name) => activeNames.has(name));

/**
 * Refuses PDFs with active content, in the spirit of `pdfid`: the object structure and every
 * Flate-compressed non-image stream (object streams included) are searched for script, launch,
 * embedded-file and form names. Encrypted PDFs and streams with other filters cannot be checked
 * and are refused as well. Not a virus scanner: files are still only offered for download.
 */
export function pdfIsInert(data: Buffer) {
  const text = data.toString('latin1');
  const structure: string[] = [];
  const pattern = /stream\r?\n/g;
  let last = 0;
  let budget = PDF_INFLATE_BUDGET;
  let streams = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match.index > 2 && text.slice(match.index - 3, match.index) === 'end') continue;
    if (++streams > PDF_MAX_STREAMS) return false;
    const start = match.index + match[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) return false;
    structure.push(text.slice(last, match.index));
    last = end + 'endstream'.length;
    pattern.lastIndex = last;
    const head = text.slice(Math.max(0, match.index - 4096), match.index);
    const dictionary = head.slice(head.lastIndexOf(' obj') + 1);
    const filter = /\/Filter\s*(\[[^\]]*\]|\/[^\s/<>[\]()%]+)/.exec(dictionary)?.[1] ?? '';
    const filters = pdfNames(filter);
    if (!filters.length) {
      // Uncompressed: searched like the rest of the structure.
      structure.push(text.slice(start, end));
      continue;
    }
    if (filters.some((name) => imageCodecs.has(name))) {
      if (filters.every((name) => imageCodecs.has(name) || name === 'FlateDecode' || name === 'Fl'))
        continue; // Image data, no PDF objects inside.
      return false;
    }
    if (!filters.every((name) => name === 'FlateDecode' || name === 'Fl')) return false;
    let inflated: Buffer;
    try {
      inflated = inflateSync(data.subarray(start, end), {
        maxOutputLength: Math.max(1, budget),
        finishFlush: 2, // Z_SYNC_FLUSH: tolerate the end-of-line before "endstream".
      });
    } catch {
      return false;
    }
    budget -= inflated.length;
    if (budget <= 0) return false;
    // Content and object streams: their objects and names count like the structure.
    if (hasActiveName(inflated.toString('latin1'))) return false;
  }
  structure.push(text.slice(last));
  return !hasActiveName(structure.join('\n'));
}

/**
 * Detects the file type from its bytes; the declared content type must agree. Text must be
 * valid UTF-8 without control characters other than tab and line breaks.
 */
export function attachmentType(data: Buffer, declared: string): SupportAttachmentType | null {
  const declaredType = declared.split(';')[0]!.trim().toLowerCase();
  const type = supportAttachmentTypes.find((t) => t === declaredType);
  if (!type) return null;
  if (type.startsWith('image/')) return imageInfo(data)?.mime === type ? type : null;
  if (type === 'application/pdf')
    return data.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return null;
  }
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(text) ? null : 'text/plain';
}

/** File name without path, control or quote characters, with an extension matching the type. */
export function attachmentName(raw: string, type: SupportAttachmentType) {
  const base = raw.split(/[\\/]/).pop() ?? '';
  let name = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  name = name.replace(/^\.+/, '');
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const allowed = extensions[type];
  let stem = dot > 0 ? name.slice(0, dot) : name;
  if (!stem) stem = type.startsWith('image/') ? 'Bild' : 'Datei';
  const suffix = allowed.includes(extension) ? extension : allowed[0]!;
  return stem.slice(0, 119 - suffix.length) + '.' + suffix;
}

/**
 * Links the sender's own unsent uploads to a request or reply in the same transaction. All of
 * them must still be pending, otherwise nothing is sent.
 */
export async function linkAttachments(
  tx: Prisma.TransactionClient,
  input: {
    ids: string[];
    uploaderId: string;
    ticketId: string;
    messageId?: string;
    internal?: boolean;
  },
) {
  if (!input.ids.length) return;
  const existing = await tx.supportAttachment.count({ where: { ticketId: input.ticketId } });
  if (existing + input.ids.length > SUPPORT_ATTACHMENTS_PER_TICKET)
    throw new BadRequestException(
      'Diese Anfrage hat schon sehr viele Anhänge. Bitte eröffne eine neue Anfrage.',
    );
  const linked = await tx.supportAttachment.updateMany({
    where: { id: { in: input.ids }, uploaderId: input.uploaderId, ticketId: null },
    data: {
      ticketId: input.ticketId,
      messageId: input.messageId ?? null,
      internal: input.internal ?? false,
    },
  });
  if (linked.count !== input.ids.length)
    throw new BadRequestException(
      'Ein Anhang ist nicht mehr verfügbar. Bitte füge ihn erneut hinzu.',
    );
}

@ApiTags('Support')
@Controller('support/attachments')
export class SupportAttachmentsController {
  constructor(@Inject(SupportService) private readonly support: SupportService) {}

  @Post()
  @HttpCode(201)
  @ApiConsumes(...supportAttachmentTypes)
  @ApiOperation({ summary: 'Upload a file (raw body) to attach to a request or reply' })
  async upload(@Req() req: Request, @Query() query: unknown): Promise<SupportAttachment> {
    const session = await this.support.auth.require(req);
    const { name } = parse(supportAttachmentQuery, query);
    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0) throw new BadRequestException(typeError);
    if (data.length > SUPPORT_ATTACHMENT_MAX_BYTES)
      throw new PayloadTooLargeException('Die Datei ist zu groß (höchstens 5 MB).');
    const type = attachmentType(data, req.get('content-type') ?? '');
    if (!type) throw new BadRequestException(typeError);
    if (type === 'application/pdf' && !pdfIsInert(data)) throw new BadRequestException(pdfError);
    await this.support.limit(session.userId, 'attachment', 60);
    const userId = session.userId;
    return this.support.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'support-attachment:' + userId}, 0))`;
      await tx.supportAttachment.deleteMany({
        where: {
          uploaderId: userId,
          ticketId: null,
          createdAt: { lt: new Date(Date.now() - 86_400_000) },
        },
      });
      const pending = await tx.supportAttachment.count({
        where: { uploaderId: userId, ticketId: null },
      });
      if (pending >= SUPPORT_PENDING_ATTACHMENTS)
        throw new BadRequestException(
          'Du hast schon viele Dateien vorbereitet. Sende sie zuerst ab oder entferne welche.',
        );
      const row = await tx.supportAttachment.create({
        data: {
          uploaderId: userId,
          name: attachmentName(name, type),
          mime: type,
          size: data.length,
          data: new Uint8Array(data),
        },
        select: attachmentSelect,
      });
      return toAttachment(row);
    });
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove an own upload that has not been sent yet' })
  async remove(@Req() req: Request, @Param('id') id: string) {
    const session = await this.support.auth.require(req);
    const removed = await this.support.db.supportAttachment.deleteMany({
      where: { id: uuid(id), uploaderId: session.userId, ticketId: null },
    });
    if (!removed.count) throw new NotFoundException('Anhang nicht gefunden.');
  }

  @Get(':id')
  @ApiOperation({
    summary: 'File of a request or reply; internal notes only for staff with access',
  })
  async file(@Req() req: Request, @Res() res: Response, @Param('id') id: string) {
    const row = await this.support.db.supportAttachment.findUnique({
      where: { id: uuid(id) },
      select: { ...attachmentSelect, data: true, ticketId: true, internal: true, uploaderId: true },
    });
    if (!row) throw new NotFoundException('Anhang nicht gefunden.');
    if (row.ticketId) {
      // Same access rule as the ticket itself; unknown tickets look like missing files.
      const { staff } = await this.support.ticket(req, row.ticketId).catch(() => {
        throw new NotFoundException('Anhang nicht gefunden.');
      });
      if (row.internal && !staff) throw new NotFoundException('Anhang nicht gefunden.');
    } else {
      const session = await this.support.auth.require(req);
      if (row.uploaderId !== session.userId) throw new NotFoundException('Anhang nicht gefunden.');
    }
    const image = row.mime.startsWith('image/');
    res.setHeader(
      'content-type',
      row.mime === 'text/plain' ? 'text/plain; charset=utf-8' : row.mime,
    );
    res.setHeader('content-length', String(row.size));
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('content-security-policy', "default-src 'none'; sandbox");
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cross-origin-resource-policy', 'same-origin');
    res.setHeader(
      'content-disposition',
      (image && req.query.download === undefined ? 'inline' : 'attachment') +
        "; filename*=UTF-8''" +
        encodeURIComponent(row.name),
    );
    res.end(Buffer.from(row.data));
  }
}
