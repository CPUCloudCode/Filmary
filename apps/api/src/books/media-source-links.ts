import { ConflictException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { BookContributionItem, MediaSourceBook } from '@filmary/contracts';
import type { Prisma } from '@filmary/database';
import type { PrismaClient } from '../platform.js';
import { workCard } from './serialization.js';

/** "Based on" links between films/series and catalog books (shared by proposals and reads). */
type Db = PrismaClient | Prisma.TransactionClient;

export function mediaId(id: string) {
  if (!z.uuid().safeParse(id).success) throw new NotFoundException('Titel nicht gefunden.');
  return id;
}
/** Catalog books by id, in the given order (unknown ids are left out). */
export async function sourceBooks(db: Db, ids: string[]): Promise<MediaSourceBook[]> {
  if (!ids.length) return [];
  const rows = await db.bookWork.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const card = workCard(row);
    return [
      {
        id: row.id,
        title: card.title,
        authors: card.authors,
        firstPublishedYear: card.firstPublishedYear,
        coverUrl: card.coverUrl,
        seriesName: card.series?.name ?? null,
        seriesPosition: card.series?.position ?? null,
      },
    ];
  });
}
/** Current "based on" books of a title, in order. */
export async function linkedBookIds(db: Db, media: string) {
  const rows = await db.mediaBookSource.findMany({
    where: { mediaId: media },
    orderBy: { position: 'asc' },
    select: { workId: true },
  });
  return rows.map((row) => row.workId);
}
/** Replaces the "based on" books of a title (published proposal or restore). */
export async function setLinkedBooks(db: Prisma.TransactionClient, media: string, ids: string[]) {
  const known = await db.bookWork.count({ where: { id: { in: ids } } });
  if (known !== ids.length)
    throw new ConflictException('Ein vorgeschlagenes Buch gibt es nicht mehr im Katalog.');
  await db.mediaBookSource.deleteMany({ where: { mediaId: media } });
  if (ids.length)
    await db.mediaBookSource.createMany({
      data: ids.map((workId, position) => ({ mediaId: media, workId, position })),
    });
}
/** Linked books now and as proposed, for "based on" proposals in queues and reviews. */
export async function withSources(db: Db, items: BookContributionItem[]) {
  const relevant = items.filter((item) => item.payload.kind === 'MEDIA_SOURCE' && item.media);
  if (!relevant.length) return items;
  const medias = [...new Set(relevant.map((item) => item.media!.id))];
  const links = await db.mediaBookSource.findMany({
    where: { mediaId: { in: medias } },
    orderBy: { position: 'asc' },
    select: { mediaId: true, workId: true },
  });
  const proposed = relevant.flatMap((item) =>
    item.payload.kind === 'MEDIA_SOURCE' ? item.payload.books : [],
  );
  const books = new Map(
    (await sourceBooks(db, [...new Set([...links.map((row) => row.workId), ...proposed])])).map(
      (book) => [book.id, book],
    ),
  );
  const pick = (ids: string[]) => ids.flatMap((id) => (books.has(id) ? [books.get(id)!] : []));
  return items.map((item) => {
    if (item.payload.kind !== 'MEDIA_SOURCE' || !item.media) return item;
    const current = links.filter((row) => row.mediaId === item.media!.id).map((row) => row.workId);
    return { ...item, sources: { current: pick(current), proposed: pick(item.payload.books) } };
  });
}
