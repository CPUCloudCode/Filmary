import { describe, expect, it } from 'vitest';
import { deletionOutcome } from '../../packages/contracts/src/support';

const people = { requesterId: 'requester', creatorId: 'creator' };
const vote = (userId: string, approve = true, admin = false) => ({ userId, approve, admin });

describe('deleting editorial content someone else created', () => {
  it('stays open with a single approval from another team member', () => {
    expect(deletionOutcome([vote('editor')], people)).toBeNull();
  });
  it('is approved by two other team members', () => {
    expect(deletionOutcome([vote('editor'), vote('developer')], people)).toBe('APPROVED');
  });
  it('is approved by one admin or by the creator alone', () => {
    expect(deletionOutcome([vote('admin', true, true)], people)).toBe('APPROVED');
    expect(deletionOutcome([vote('creator')], people)).toBe('APPROVED');
  });
  it('never counts the requester, not even with admin rights', () => {
    expect(deletionOutcome([vote('requester', true, true), vote('editor')], people)).toBeNull();
  });
  it('is rejected by an admin, the creator or two others', () => {
    expect(deletionOutcome([vote('admin', false, true)], people)).toBe('REJECTED');
    expect(deletionOutcome([vote('creator', false)], people)).toBe('REJECTED');
    expect(deletionOutcome([vote('a', false), vote('b', false)], people)).toBe('REJECTED');
    expect(deletionOutcome([vote('a', false), vote('b')], people)).toBeNull();
  });
  it('lets approval win when both sides are complete', () => {
    expect(deletionOutcome([vote('a', false), vote('admin', true, true)], people)).toBe('APPROVED');
  });
});
