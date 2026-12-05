import { z } from 'zod';

/** One signed-in device; no IP address or raw user agent is kept. */
export interface AccountSession {
  /** Opaque id for ending this session. */
  id: string;
  /** Coarse label such as "Firefox · Windows"; empty when unknown. */
  device: string;
  createdAt: string | null;
  lastActiveAt: string | null;
  /** Signed in with "Remember me". */
  persistent: boolean;
  /** The session of this request. */
  current: boolean;
}

/** Account deletion is confirmed by typing the own handle. */
export const accountDeletionInput = z
  .object({ confirm: z.string().trim().min(1).max(40) })
  .strict();

export interface AccountDeletionResult {
  /** Next step: Keycloak's own confirmation for deleting the sign-in identity. */
  next: string;
}
