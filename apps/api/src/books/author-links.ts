import { NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { authorKey, bookAuthorFields, type BookAuthorFields } from '@taleshelf/contracts';
import type { Prisma } from '@taleshelf/database';

type Tx = Prisma.TransactionClient;
export type AuthorRow = Prisma.BookAuthorGetPayload<object>;
/** Author fields in display order; `translations` only ever comes from the community. */
export const authorFieldKeys = [
  'bio',
  'photoUrl',
  'bornYear',
  'diedYear',
  'location',
  'website',
  'translations',
] as const satisfies readonly (keyof BookAuthorFields)[];
const sourceData = z
  .object({
    bio: z.string().catch(''),
    photoUrl: z.string().nullable().catch(null),
    bornYear: z.number().int().nullable().catch(null),
    diedYear: z.number().int().nullable().catch(null),
    location: z.string().nullable().catch(null),
  })
  .partial();
const empty = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === '' ||
  (typeof value === 'object' && !Array.isArray(value) && !Object.keys(value as object).length);

/**
 * Keeps the author pages of a work in line with its author names (normalized name match).
 * Runs inside the transaction that materializes the work, so every import path links authors.
 */
export async function linkAuthors(tx: Tx, workId: string, names: string[]) {
  const keys: { key: string; name: string }[] = [];
  for (const raw of names.slice(0, 20)) {
    const name = raw.trim().slice(0, 200);
    const key = authorKey(name).slice(0, 200);
    if (key && !keys.some((item) => item.key === key)) keys.push({ key, name });
  }
  for (const { key, name } of keys)
    await tx.$executeRaw`INSERT INTO "BookAuthor" ("id", "name", "nameKey", "updatedAt")
      VALUES (gen_random_uuid(), ${name}, ${key}, now()) ON CONFLICT ("nameKey") DO NOTHING`;
  const authors = keys.length
    ? await tx.bookAuthor.findMany({
        where: { nameKey: { in: keys.map((item) => item.key) } },
        select: { id: true, nameKey: true },
      })
    : [];
  const desired = keys.flatMap(({ key }, position) => {
    const author = authors.find((item) => item.nameKey === key);
    return author ? [{ authorId: author.id, position }] : [];
  });
  const current = await tx.bookWorkAuthor.findMany({ where: { workId } });
  const unchanged =
    current.length === desired.length &&
    desired.every((item) =>
      current.some((row) => row.authorId === item.authorId && row.position === item.position),
    );
  if (unchanged) return;
  await tx.bookWorkAuthor.deleteMany({ where: { workId } });
  if (desired.length)
    await tx.bookWorkAuthor.createMany({
      data: desired.map((item) => ({ workId, ...item })),
    });
}
/** Shown values: Hardcover first, the community fills gaps; locked community values win. */
export function materializeAuthor(row: AuthorRow) {
  const source = sourceData.safeParse(row.sourceData);
  const external: Record<string, unknown> = source.success ? source.data : {};
  const localParsed = bookAuthorFields.partial().safeParse(row.localFields);
  const local: Record<string, unknown> = localParsed.success ? localParsed.data : {};
  const fields: Record<string, unknown> = {};
  const fieldSources: Record<string, 'hardcover' | 'local'> = {};
  for (const key of authorFieldKeys) {
    const locked = row.lockedFields.includes(key) && !empty(local[key]);
    if (!locked && !empty(external[key])) {
      fields[key] = external[key];
      fieldSources[key] = 'hardcover';
    } else if (!empty(local[key])) {
      fields[key] = local[key];
      fieldSources[key] = 'local';
    } else fields[key] = key === 'bio' ? '' : key === 'translations' ? {} : null;
  }
  return { fields: fields as unknown as BookAuthorFields, fieldSources };
}
export async function rematerializeAuthor(tx: Tx, id: string) {
  const row = await tx.bookAuthor.findUnique({ where: { id } });
  if (!row) throw new NotFoundException('Autor:in nicht gefunden.');
  const { fields, fieldSources } = materializeAuthor(row);
  await tx.bookAuthor.update({
    where: { id },
    data: {
      bio: fields.bio,
      photoUrl: fields.photoUrl,
      bornYear: fields.bornYear,
      diedYear: fields.diedYear,
      location: fields.location,
      website: fields.website,
      translations: fields.translations,
      fieldSources,
    },
  });
  // Favourites keep a snapshot of name and picture; keep the picture current.
  await tx.favoriteEntity.updateMany({
    where: { kind: 'AUTHOR', externalId: id },
    data: { imagePath: fields.photoUrl },
  });
}
