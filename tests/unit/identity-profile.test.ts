import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  initialProfileIdentity,
  isPlaceholderUsername,
  isReservedUsername,
  mayHaveSuffix,
  usernameCandidates,
} from '../../apps/api/src/auth/profile-identity.js';
describe('public profile provisioning', () => {
  it('uses the chosen username when no personal name is supplied', () => {
    expect(initialProfileIdentity('cinema_friend', undefined, 'viewer_fallback')).toEqual({
      username: 'cinema_friend',
      displayName: 'cinema_friend',
    });
  });
  it('uses an optional first name for display without changing the handle', () => {
    expect(initialProfileIdentity('cinema_friend', '  Lea  ', 'viewer_fallback')).toEqual({
      username: 'cinema_friend',
      displayName: 'Lea',
    });
  });
  it('never turns legacy email login identifiers into public handles or names', () => {
    expect(initialProfileIdentity('private@example.test', undefined, 'viewer_fallback')).toEqual({
      username: 'viewer_fallback',
      displayName: 'Filmfreund',
    });
  });
  it('normalizes URL handles and prevents reserved handles', () => {
    expect(initialProfileIdentity('42.Cinéma', undefined, 'viewer_fallback').username).toBe(
      'u_42_cinema',
    );
    expect(initialProfileIdentity('admin', undefined, 'viewer_fallback').username).toBe(
      'viewer_fallback',
    );
    expect(initialProfileIdentity('a'.repeat(70), 'b'.repeat(80), 'viewer_fallback')).toEqual({
      username: 'a'.repeat(24),
      displayName: 'b'.repeat(60),
    });
  });
});
describe('identity registration policy', () => {
  const profile = JSON.parse(readFileSync('apps/identity/user-profile.json', 'utf8'));
  const realm = JSON.parse(readFileSync('apps/identity/realm.json', 'utf8'));
  it('enables confirmed self-service deletion on a fresh realm', () => {
    expect(
      realm.requiredActions.find((action: { alias: string }) => action.alias === 'delete_account'),
    ).toMatchObject({ enabled: true, defaultAction: false });
    const defaults = realm.roles.realm.find(
      (role: { name: string }) => role.name === realm.defaultRole.name,
    );
    expect(defaults.composites.client.account).toContain('delete-account');
  });
  it('requires username/email, keeps first name optional and hides surname for end users', () => {
    expect(realm.registrationEmailAsUsername).toBe(false);
    expect(realm.loginWithEmailAllowed).toBe(true);
    expect(
      profile.attributes.find((attribute: { name: string }) => attribute.name === 'username')
        .required.roles,
    ).toContain('user');
    expect(
      profile.attributes.find((attribute: { name: string }) => attribute.name === 'email').required
        .roles,
    ).toContain('user');
    expect(
      profile.attributes.find((attribute: { name: string }) => attribute.name === 'firstName')
        .required,
    ).toBeUndefined();
    expect(
      profile.attributes.find((attribute: { name: string }) => attribute.name === 'lastName')
        .permissions.view,
    ).not.toContain('user');
  });
  it('ships the same policy in the realm import used for new deployments', () => {
    const config =
      realm.components['org.keycloak.userprofile.UserProfileProvider'][0].config[
        'kc.user.profile.config'
      ][0];
    expect(JSON.parse(config)).toEqual(profile);
  });
});

describe('handles offered in the first steps', () => {
  it('replaces only placeholders, never a name someone may have chosen', () => {
    expect(isPlaceholderUsername('viewer_0123456789abcdef')).toBe(true);
    // Ends like an appended suffix, but could be a birthday: suggestions only.
    for (const kept of ['cinema_friend_0a1b2c3d', 'max_19901224']) {
      expect(isPlaceholderUsername(kept), kept).toBe(false);
      expect(mayHaveSuffix(kept), kept).toBe(true);
    }
    for (const chosen of ['cinema_friend', 'viewer_lea', 'lea_2026'])
      expect(isPlaceholderUsername(chosen) || mayHaveSuffix(chosen), chosen).toBe(false);
  });
  it('derives valid handles from the display name only', () => {
    expect(usernameCandidates('Léa Groß', [42, 777])).toEqual([
      'lea',
      'lea_gross',
      'lea_films',
      'lea_reads',
      'lea42',
      'lea777',
    ]);
    // Too short on its own, but still useful with an ending.
    expect(usernameCandidates('Bo', [42])).toEqual(['bo_films', 'bo_reads', 'bo42']);
  });
  it('never offers reserved, malformed or overlong handles', () => {
    expect(usernameCandidates('Admin', [])).not.toContain('admin');
    expect(isReservedUsername('admin')).toBe(true);
    for (const name of [
      'x'.repeat(60),
      '42 Leo',
      '___',
      '李雷',
      'Anna-Maria von der Heide Schmidt',
    ])
      for (const handle of usernameCandidates(name, [12, 345, 6789]))
        expect(handle).toMatch(/^[a-z][a-z0-9_]{2,23}$/);
    expect(usernameCandidates('李雷', [12])).toEqual([]);
    expect(usernameCandidates('Filmfreund', [12])).toEqual([]);
  });
});
