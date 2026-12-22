import { createHash } from 'node:crypto';
import { VERIFICATION_RULE } from '@taleshelf/contracts';

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/**
 * Proof code of a person's n-th request. It only has to be unique per account and request: it
 * proves that whoever controls the linked channel also asked from this account.
 */
export function proofCode(userId: string, attempt: number) {
  const digest = createHash('sha256').update(userId + ':' + attempt + ':taleshelf-verification');
  const bytes = digest.digest();
  let code = '';
  for (let index = 0; index < 8; index++) code += CODE_ALPHABET[bytes[index]! % 32];
  return 'taleshelf-' + code.toLowerCase();
}

/** Counts the current votes; one admin or two votes decide either way. */
export function tally(votes: { verdict: string; admin: boolean }[]) {
  const approvals = votes.filter((vote) => vote.verdict === 'APPROVE');
  const rejections = votes.filter((vote) => vote.verdict === 'REJECT');
  const reached = (list: typeof votes) =>
    list.filter((vote) => vote.admin).length >= VERIFICATION_RULE.admins ||
    list.length >= VERIFICATION_RULE.moderators;
  return {
    approvals: approvals.length,
    rejections: rejections.length,
    adminApproved: approvals.some((vote) => vote.admin),
    approved: reached(approvals),
    rejected: reached(rejections),
  };
}
