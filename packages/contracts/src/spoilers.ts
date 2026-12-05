import { z } from 'zod';

/** A regular episode (season ≥ 1) that content presupposes: "spoilers up to S02E04". */
export const episodeMark = z
  .object({
    season: z.number().int().min(1).max(999),
    episode: z.number().int().min(1).max(9999),
  })
  .strict();
export type EpisodeMark = z.infer<typeof episodeMark>;

/**
 * Content the viewer has not reached yet. The server leaves out title, text and previews and
 * sends this instead; the viewer can still reveal it on purpose.
 */
export interface SpoilerGate {
  media: { id: string; title: string; posterPath: string | null };
  until: EpisodeMark;
  /** Furthest regular episode the viewer has seen without gaps; null when none (or a guest). */
  progress: EpisodeMark | null;
}

/** S02E04 */
export function episodeCode(mark: EpisodeMark) {
  return 'S' + String(mark.season).padStart(2, '0') + 'E' + String(mark.episode).padStart(2, '0');
}
