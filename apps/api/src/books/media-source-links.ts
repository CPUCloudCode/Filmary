import { ConflictException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  otherMediaSources,
  type BookContributionItem,
  type MediaSourceBook,
  type OtherMediaSource,
} from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';
import type { PrismaClient } from '../platform.js';
import { workCard } from './serialization.js';

/** "Based on" links between films/series and catalog books (shared by proposals and reads). */
type Db = PrismaClient | Prisma.TransactionClient;
export async function canonicalBookIds(db: Db, ids: string[]) {
  if (!ids.length) return [];
  const redirects = new Map(
    (
      await db.bookWorkRedirect.findMany({
        where: { id: { in: ids } },
        select: { id: true, targetId: true },
      })
    ).map(({ id, targetId }) => [id, targetId]),
  );
  return [...new Set(ids.map((id) => redirects.get(id) ?? id))];
}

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
export async function linkedOtherSources(db: Db, media: string) {
  const row = await db.media.findUnique({
    where: { id: media },
    select: { otherAdaptationSources: true },
  });
  return otherMediaSources.parse(row?.otherAdaptationSources ?? []);
}

export async function setLinkedOtherSources(
  db: Prisma.TransactionClient,
  media: string,
  sources?: OtherMediaSource[],
) {
  if (sources)
    await db.media.update({
      where: { id: media },
      data: { otherAdaptationSources: sources },
    });
}
/** Replaces the "based on" books of a title (published proposal or restore). */
export async function setLinkedBooks(db: Prisma.TransactionClient, media: string, ids: string[]) {
  ids = await canonicalBookIds(db, ids);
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
  const [links, other] = await Promise.all([
    db.mediaBookSource.findMany({
      where: { mediaId: { in: medias } },
      orderBy: { position: 'asc' },
      select: { mediaId: true, workId: true },
    }),
    db.media.findMany({
      where: { id: { in: medias } },
      select: { id: true, otherAdaptationSources: true },
    }),
  ]);
  const currentOthers = new Map(
    other.map((row) => [row.id, otherMediaSources.parse(row.otherAdaptationSources)]),
  );
  const proposed = relevant.flatMap((item) =>
    item.payload.kind === 'MEDIA_SOURCE' ? item.payload.books : [],
  );
  const redirected = new Map(
    (
      await db.bookWorkRedirect.findMany({
        where: { id: { in: proposed } },
        select: { id: true, targetId: true },
      })
    ).map(({ id, targetId }) => [id, targetId]),
  );
  const canonical = (id: string) => redirected.get(id) ?? id;
  const books = new Map(
    (
      await sourceBooks(db, [
        ...new Set([...links.map((row) => row.workId), ...proposed.map(canonical)]),
      ])
    ).map((book) => [book.id, book]),
  );
  const pick = (ids: string[]) =>
    [...new Set(ids.map(canonical))].flatMap((id) => (books.has(id) ? [books.get(id)!] : []));
  return items.map((item) => {
    if (item.payload.kind !== 'MEDIA_SOURCE' || !item.media) return item;
    const current = links.filter((row) => row.mediaId === item.media!.id).map((row) => row.workId);
    return {
      ...item,
      sources: {
        current: pick(current),
        proposed: pick(item.payload.books),
        currentOther: currentOthers.get(item.media.id) ?? [],
        ...(item.payload.other ? { proposedOther: item.payload.other } : {}),
      },
    };
  });
}
