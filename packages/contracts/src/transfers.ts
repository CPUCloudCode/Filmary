import { z } from 'zod';

export const exportSections = [
  'movies',
  'series',
  'books',
  'lists',
  'social',
  'planning',
  'profile',
  'support',
] as const;
export type ExportSection = (typeof exportSections)[number];

export const exportFormatSections = {
  archive: exportSections,
  spreadsheet: ['movies', 'series'],
  letterboxd: ['movies', 'lists'],
  simkl: ['movies', 'series'],
  goodreads: ['books'],
} as const satisfies Record<string, readonly ExportSection[]>;
export const exportFormat = z.enum(
  Object.keys(exportFormatSections) as [ExportFormat, ...ExportFormat[]],
);
export type ExportFormat = keyof typeof exportFormatSections;
export const exportOptions = z
  .strictObject({
    format: exportFormat.default('archive'),
    sections: z.array(z.enum(exportSections)).min(1).max(exportSections.length).optional(),
  })
  .transform(({ format, sections }, ctx) => {
    const available: readonly ExportSection[] = exportFormatSections[format];
    if (sections?.some((section) => !available.includes(section))) {
      ctx.addIssue({ code: 'custom', message: 'Unsupported section for export format' });
      return z.NEVER;
    }
    return {
      format,
      sections: available.filter((section) => !sections || sections.includes(section)),
    };
  });
export type ExportOptions = z.output<typeof exportOptions>;

export const transferMergePolicy = z.enum(['KEEP', 'OVERWRITE']);
export const transferOptions = z
  .object({
    source: z.enum(['letterboxd', 'spreadsheet']).default('letterboxd'),
    ratingScale: z.enum(['5', '10', '100']).default('10'),
    defaultStatus: z.enum(['COMPLETED', 'PLANNING']).default('COMPLETED'),
    visibility: z.enum(['PRIVATE', 'FOLLOWERS', 'PUBLIC']).default('PRIVATE'),
    mergePolicy: transferMergePolicy.default('KEEP'),
    /** Source column -> canonical field. Unknown columns are retained in the source file. */
    columns: z
      .record(
        z.string().max(100),
        z.enum([
          'title',
          'year',
          'type',
          'tmdbId',
          'imdbId',
          'status',
          'rating',
          'watchedAt',
          'notes',
          'review',
          'favorite',
          'list',
          'ignore',
        ]),
      )
      .default({}),
  })
  .strict();
export type TransferOptions = z.infer<typeof transferOptions>;
export const transferStates = [
  'QUEUED',
  'MATCHING',
  'PREVIEW',
  'IMPORTING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'UNDOING',
  'UNDONE',
] as const;
export type TransferState = (typeof transferStates)[number];
export interface ImportCandidate {
  tmdbId: string;
  title: string;
  year: number | null;
}
export interface ImportWatch {
  date: string | null;
  key: string;
}
export interface ImportPayload {
  title: string;
  year: number | null;
  type: 'MOVIE' | 'TV';
  tmdbId?: string;
  imdbId?: string;
  sourceKey: string;
  status: 'PLANNING' | 'WATCHING' | 'COMPLETED' | 'ON_HOLD' | 'DROPPED' | 'REWATCHING';
  rating?: number;
  favorite: boolean;
  notes: string;
  /** Fields actually supplied by the source, rather than inferred parser defaults. */
  providedFields?: ('status' | 'favorite')[];
  reviews: { body: string; date: string | null }[];
  watches: ImportWatch[];
  lists: string[];
  listMetadata?: Record<string, { description: string; position: number | null }>;
}
export interface TransferSummary {
  total: number;
  ready: number;
  review: number;
  skipped: number;
  applied: number;
  processed: number;
  warnings: string[];
}
export interface DataTransfer {
  id: string;
  kind: 'IMPORT' | 'EXPORT';
  status: TransferState;
  filename: string;
  visibility: TransferOptions['visibility'];
  mergePolicy: TransferOptions['mergePolicy'];
  summary: TransferSummary;
  error: string | null;
  createdAt: string;
  expiresAt: string;
}
export interface ImportPreviewRow {
  id: string;
  position: number;
  payload: ImportPayload;
  status: string;
  candidates: ImportCandidate[];
  message: string | null;
  existingEntry?: { status: ImportPayload['status'] | null; rating: number | null } | null;
}
