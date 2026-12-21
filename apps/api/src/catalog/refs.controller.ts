import { Controller, Get, Param, Inject, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiParam } from '@nestjs/swagger';
import { parseRef, refRange, slugify } from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';

/**
 * Readable addresses (`5923f600-death-of-a-unicorn`) to ids for the title and book pages. Only
 * the id comes back; each page applies its own access rules afterwards.
 */
@ApiTags('Catalog')
@Controller('refs')
export class RefsController {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}
  @Get('media/:ref')
  @ApiParam({ name: 'ref', description: 'Full id or first eight hex digits plus optional slug' })
  async media(@Param('ref') ref: string) {
    return this.resolve(ref, async (prefix) =>
      (
        await this.db.media.findMany({
          where: { id: refRange(prefix) },
          select: {
            id: true,
            title: true,
            originalTitle: true,
            translations: { select: { title: true } },
          },
          take: 10,
        })
      ).map((row) => ({
        id: row.id,
        // Links use the title in the reader's language.
        titles: [row.title, row.originalTitle ?? '', ...row.translations.map((item) => item.title)],
      })),
    );
  }
  @Get('books/:ref')
  @ApiParam({ name: 'ref', description: 'Full id or first eight hex digits plus optional slug' })
  async book(@Param('ref') ref: string) {
    const resolved = await this.resolve(ref, async (prefix) => {
      const [works, redirects] = await Promise.all([
        this.db.bookWork.findMany({
          where: { id: refRange(prefix) },
          select: { id: true, title: true, translations: true },
          take: 10,
        }),
        this.db.bookWorkRedirect.findMany({
          where: { id: refRange(prefix) },
          select: { id: true, title: true },
          take: 10,
        }),
      ]);
      return [
        ...works.map((row) => ({
          id: row.id,
          // Community translations: {de: {title, description}, …}.
          titles: [
            row.title,
            ...Object.values((row.translations ?? {}) as Record<string, { title?: unknown }>).map(
              (item) => (typeof item?.title === 'string' ? item.title : ''),
            ),
          ],
        })),
        ...redirects.map(({ id, title }) => ({ id, titles: [title] })),
      ];
    });
    const redirected = await this.db.bookWorkRedirect.findUnique({
      where: { id: resolved.id },
      select: { targetId: true },
    });
    return { id: redirected?.targetId ?? resolved.id };
  }
  private async resolve(
    ref: string,
    find: (prefix: string) => Promise<{ id: string; titles: string[] }[]>,
  ): Promise<{ id: string }> {
    const parsed = parseRef(ref);
    if (!parsed) throw new NotFoundException('Nicht gefunden.');
    if ('id' in parsed) return { id: parsed.id };
    const rows = await find(parsed.prefix);
    // A shared prefix is decided by the slug, which links built here always carry.
    const match =
      rows.length === 1
        ? rows[0]
        : rows.find((row) =>
            row.titles.some((title) => !!parsed.slug && slugify(title) === parsed.slug),
          );
    if (!match) throw new NotFoundException('Nicht gefunden.');
    return { id: match.id };
  }
}
