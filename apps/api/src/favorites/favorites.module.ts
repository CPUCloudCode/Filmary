import {
  Module,
  Controller,
  Get,
  Put,
  Delete,
  Body,
  Req,
  Param,
  Inject,
  BadRequestException,
  HttpCode,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags, ApiCookieAuth } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import {
  favoriteEntityOrder,
  favoriteCharacterId,
  favoriteKind,
  parseCharacterFavoriteId,
  type FavoriteEntityItem,
  type FavoriteKind,
} from '@taleshelf/contracts';
import { DB, type PrismaClient } from '../platform.js';
import { AuthService } from '../auth/auth.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule, CatalogService } from '../catalog/catalog.module.js';
import { BooksModule } from '../books/books.module.js';
import { BookCatalogService } from '../books/catalog.js';
import { requestLanguage } from '../i18n.js';

const tmdbId = z.string().regex(/^[1-9][0-9]{0,11}$/);
const authorId = z.uuid();
const characterId = z.string().regex(favoriteCharacterId);
const seriesId = z.string().regex(/^s[1-9][0-9]{0,9}$/);
/**
 * TMDB ids for people, studios and networks; author pages use their Taleshelf id, characters the
 * Taleshelf title id plus the TMDB id of the actor, book series their Hardcover id ("s<id>").
 */
function parse(kindParam: string, idParam: string): { kind: FavoriteKind; externalId: string } {
  const kind = favoriteKind.safeParse(kindParam.toUpperCase());
  if (!kind.success) throw new BadRequestException('Ungültiger Favorit.');
  const id = (
    kind.data === 'AUTHOR'
      ? authorId
      : kind.data === 'CHARACTER'
        ? characterId
        : kind.data === 'BOOK_SERIES'
          ? seriesId
          : tmdbId
  ).safeParse(idParam);
  if (!id.success) throw new BadRequestException('Ungültiger Favorit.');
  return { kind: kind.data, externalId: id.data };
}
export function serializeFavorite(row: {
  kind: FavoriteEntityItem['kind'];
  externalId: string;
  name: string;
  imagePath: string | null;
  subtitle: string;
  createdAt: Date;
}): FavoriteEntityItem {
  return {
    kind: row.kind,
    externalId: row.externalId,
    name: row.name,
    imagePath: row.imagePath,
    subtitle: row.subtitle,
    createdAt: row.createdAt.toISOString(),
  };
}
/** Own order first; favourites never sorted keep the newest-first order after them. */
export const favoriteEntityOrderBy = [
  { position: { sort: 'asc' as const, nulls: 'last' as const } },
  { createdAt: 'desc' as const },
];
/**
 * Favourite people, characters, studios, networks and authors. Name and image are snapshotted
 * from TMDB (or the author page), never from the client.
 */
@ApiTags('Favorites')
@ApiCookieAuth()
@Controller('favorites')
class FavoritesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DB) private readonly db: PrismaClient,
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(BookCatalogService) private readonly books: BookCatalogService,
  ) {}
  @Get() async list(@Req() req: Request) {
    const session = await this.auth.require(req);
    const rows = await this.db.favoriteEntity.findMany({
      where: { userId: session.userId },
      orderBy: favoriteEntityOrderBy,
      take: 500,
    });
    return { items: rows.map(serializeFavorite) };
  }
  /** Stores the own order of favourite people, studios or networks. */
  @Put('order') @HttpCode(204) async order(@Req() req: Request, @Body() body: unknown) {
    const session = await this.auth.require(req);
    const parsed = favoriteEntityOrder.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Ungültige Reihenfolge.');
    await this.db.$transaction(
      parsed.data.items.map((item, index) =>
        this.db.favoriteEntity.updateMany({
          where: { userId: session.userId, kind: item.kind, externalId: item.externalId },
          data: { position: index },
        }),
      ),
    );
  }
  @Put(':kind/:id') async add(
    @Req() req: Request,
    @Param('kind') kindParam: string,
    @Param('id') id: string,
  ) {
    const session = await this.auth.require(req);
    const { kind, externalId: tmdbId } = parse(kindParam, id);
    const language = requestLanguage(req);
    const snapshot =
      kind === 'AUTHOR'
        ? await this.authorSnapshot(tmdbId)
        : kind === 'BOOK_SERIES'
          ? await this.seriesSnapshot(tmdbId, language)
          : kind === 'CHARACTER'
            ? await this.characterSnapshot(tmdbId, language)
            : kind === 'PERSON'
              ? await this.catalog.personPreview(tmdbId, language).then((person) => ({
                  name: person.name,
                  imagePath: person.profilePath,
                  subtitle: person.department ?? '',
                }))
              : await this.catalog.company(kind, tmdbId, language).then((company) => ({
                  name: company.name,
                  imagePath: company.logoPath,
                  subtitle: company.originCountry ?? '',
                }));
    const row = await this.db.favoriteEntity.upsert({
      where: { userId_kind_externalId: { userId: session.userId, kind, externalId: tmdbId } },
      create: { userId: session.userId, kind, externalId: tmdbId, ...snapshot },
      update: snapshot,
    });
    return serializeFavorite(row);
  }
  /**
   * Role name, actor photo and "Actor · Title" of a character, taken from the title's cached
   * TMDB credits. Only roles listed on the title page can be saved.
   */
  private async characterSnapshot(id: string, language: string) {
    const ref = parseCharacterFavoriteId(id);
    if (!ref) throw new BadRequestException('Ungültiger Favorit.');
    const title = await this.catalog.detail(ref.mediaId, language);
    if (!title.extrasAvailable)
      throw new ServiceUnavailableException('Die Besetzung ist gerade nicht verfügbar.');
    const credit = title.cast.find((item) => item.id === ref.personId);
    const role = credit?.role.trim();
    if (!credit || !role) throw new NotFoundException('Rolle nicht gefunden.');
    return {
      name: role.slice(0, 200),
      imagePath: credit.profilePath,
      subtitle: credit.name + ' · ' + title.title,
    };
  }
  /** Name, first cover and author of a Hardcover series (cached; never from the client). */
  private async seriesSnapshot(id: string, language: string) {
    const series = await this.books.series(id, language);
    const first = series.books.find((book) => book.primary) ?? series.books[0];
    const cover = first?.item.preferredEdition?.coverUrl ?? first?.item.coverUrl ?? null;
    return {
      name: series.name.slice(0, 200),
      imagePath: cover ?? series.covers[0]?.coverUrl ?? null,
      subtitle: (series.author?.name ?? series.authorName ?? '').slice(0, 200),
    };
  }
  /** Name, photo and years of an author page (never from the client). */
  private async authorSnapshot(id: string) {
    const author = await this.db.bookAuthor.findUnique({
      where: { id },
      select: { name: true, photoUrl: true, bornYear: true, diedYear: true },
    });
    if (!author) throw new NotFoundException('Autor:in nicht gefunden.');
    return {
      name: author.name,
      imagePath: author.photoUrl,
      subtitle:
        author.bornYear || author.diedYear
          ? [author.bornYear ?? '?', author.diedYear ?? ''].join(author.diedYear ? '–' : '')
          : '',
    };
  }
  @Delete(':kind/:id') @HttpCode(204) async remove(
    @Req() req: Request,
    @Param('kind') kindParam: string,
    @Param('id') id: string,
  ) {
    const session = await this.auth.require(req);
    const { kind, externalId: tmdbId } = parse(kindParam, id);
    await this.db.favoriteEntity.deleteMany({
      where: { userId: session.userId, kind, externalId: tmdbId },
    });
  }
}
@Module({ imports: [AuthModule, CatalogModule, BooksModule], controllers: [FavoritesController] })
export class FavoritesModule {}
