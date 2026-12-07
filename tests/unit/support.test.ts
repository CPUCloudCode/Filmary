import { describe, expect, it } from 'vitest';
import {
  permissionsFor,
  effectiveStaffRoles,
  staffPermissions,
  staffMemberInput,
  ideaInput,
  ticketUpdateInput,
  ideaVoteInput,
  composeReportReason,
  splitReportReason,
  reportDetailsMin,
} from '../../packages/contracts/src/support.js';

describe('staff authority boundaries', () => {
  it('grants all permissions only to owner/admin and ignores untrusted role names', () => {
    expect(permissionsFor([], true)).toEqual([...staffPermissions]);
    expect(permissionsFor(['ADMIN'])).toEqual([...staffPermissions]);
    expect(permissionsFor(['OWNER', 'fixture-user', '__proto__', 'root'])).toEqual([]);
  });
  it('keeps community experts, developers, support and editors within their jobs', () => {
    expect(permissionsFor(['COMMUNITY_EXPERT'])).toEqual(['community']);
    expect(permissionsFor(['DEVELOPER'])).not.toContain('team');
    expect(permissionsFor(['SUPPORT'])).not.toContain('reports');
    expect(permissionsFor(['EDITOR'])).not.toContain('tickets');
    expect(new Set(permissionsFor(['SUPPORT', 'DEVELOPER']))).toEqual(
      new Set(['tickets', 'ideas', 'roadmap']),
    );
  });
  it('rejects owner assignment, duplicate roles and mass-assigned private fields', () => {
    const userId = '435cfd1a-bac0-452d-8059-2bb1861ded45';
    const target = { userId, previousRoles: [] };
    expect(staffMemberInput.safeParse({ username: 'viewer', roles: ['SUPPORT'] }).success).toBe(
      false,
    );
    expect(staffMemberInput.safeParse({ ...target, roles: ['OWNER'] }).success).toBe(false);
    expect(staffMemberInput.safeParse({ ...target, roles: ['ADMIN', 'ADMIN'] }).success).toBe(
      false,
    );
    expect(staffMemberInput.safeParse({ ...target, roles: ['SUPPORT'] }).success).toBe(true);
    expect(
      ideaInput.safeParse({
        title: 'A great idea',
        body: 'Description for the idea',
        acceptedAt: new Date(),
      }).success,
    ).toBe(false);
  });
  it('combines application roles with the supported Keycloak grants', () => {
    expect(effectiveStaffRoles(['MODERATOR', 'SUPPORT'], ['moderator', 'admin', 'owner'])).toEqual([
      'ADMIN',
      'SUPPORT',
      'MODERATOR',
    ]);
  });
  it('requires a revision for updates and a bounded vote', () => {
    expect(ticketUpdateInput.safeParse({ status: 'CLOSED' }).success).toBe(false);
    expect(ticketUpdateInput.safeParse({ status: 'CLOSED', version: 0 }).success).toBe(true);
    expect(ideaVoteInput.safeParse({ value: 2 }).success).toBe(false);
  });
  it('stores report reasons readably and within each endpoint limit', () => {
    expect(composeReportReason('SPAM', '  ', 500)).toBe('Spam oder Werbung');
    expect(composeReportReason('SPOILER', 'Ende   verraten', 500)).toBe(
      'Unmarkierter Spoiler: Ende verraten',
    );
    expect(composeReportReason('OTHER', 'x'.repeat(900), 500)).toHaveLength(500);
    // Shortest label still satisfies the strictest minimum length (5 characters).
    expect(composeReportReason('OTHER', '', 1000).length).toBeGreaterThanOrEqual(5);
    expect(reportDetailsMin('OTHER')).toBe(5);
    expect(reportDetailsMin('HATE')).toBe(0);
    expect(splitReportReason('Hass oder Diskriminierung: Beleidigung')).toEqual({
      label: 'Hass oder Diskriminierung',
      details: 'Beleidigung',
    });
    expect(splitReportReason('Freitext ohne Grund')).toEqual({
      label: null,
      details: 'Freitext ohne Grund',
    });
  });
});
