import type { Environment } from '../platform.js';

export type EarlyAccess = 'ALPHA' | 'BETA';

/**
 * Badge for an account created now. The password gate of the closed test wins over the open
 * beta switch, so the gateway and the badge can never disagree.
 */
export function earlyAccessFor(env: Pick<Environment, 'BETA_GATE' | 'OPEN_BETA'>) {
  if (env.BETA_GATE === 'on') return 'ALPHA' as const;
  if (env.OPEN_BETA === 'on') return 'BETA' as const;
  return null;
}
