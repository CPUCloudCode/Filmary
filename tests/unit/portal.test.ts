import { describe, expect, it } from 'vitest';
import { localHref, portalHref } from '../../packages/portal/src/links';
import { parseRelease } from '../../packages/portal/src/releases';
import { safeMarkdownHref } from '../../packages/portal/src/markdown';
import { sessionMatchesClient } from '../../apps/api/src/auth/session-lifecycle';

describe('separate Taleshelf support application', () => {
  const origins = {
    appOrigin: 'https://taleshelf.example',
    supportOrigin: 'https://support.taleshelf.example',
  };
  it('routes support and staff links to the portal and content links to Taleshelf', () => {
    expect(portalHref('/support', origins)).toBe(origins.supportOrigin + '/');
    expect(portalHref('/support/ideas/123?view=all', origins)).toBe(
      origins.supportOrigin + '/ideas/123?view=all',
    );
    expect(portalHref('/staff?area=team', origins)).toBe(
      origins.supportOrigin + '/staff?area=team',
    );
    expect(portalHref('/u/fixture-user', origins)).toBe(origins.appOrigin + '/u/fixture-user');
    expect(portalHref('/ideas/123', origins)).toBe(origins.supportOrigin + '/ideas/123');
    expect(portalHref('/api/auth/login?returnTo=/tickets', origins)).toBe(
      '/api/auth/login?returnTo=/tickets',
    );
  });
  it('navigates client-side only within the current portal application', () => {
    expect(localHref('/support', 'support')).toBe('/');
    expect(localHref('/support/ideas/1?mine=1', 'support')).toBe('/ideas/1?mine=1');
    expect(localHref('/support?q=x', 'support')).toBe('/?q=x');
    expect(localHref('/staff/tickets/1', 'staff')).toBe('/tickets/1');
    expect(localHref('/staff', 'support')).toBeNull();
    expect(localHref('/support/ideas', 'staff')).toBeNull();
    expect(localHref('/u/fixture-user', 'support')).toBeNull();
    expect(localHref('/support/ideas', 'web')).toBeNull();
  });
  it('splits version, title and date from release notes', () => {
    const note = parseRelease({
      version: '0.4.0',
      markdown: [
        '# 0.4.0 · Neues Portal',
        '',
        '13. November 2026',
        '',
        '## Neu',
        '',
        '- Etwas',
      ].join('\n'),
    });
    expect(note.title).toBe('Neues Portal');
    expect(note.date).toBe('13. November 2026');
    expect(note.body).toContain('## Neu');
    expect(note.body).not.toContain('Neues Portal');
    expect(parseRelease({ version: '1.0.0', markdown: '- Nur eine Liste' }).title).toBe(
      'Version 1.0.0',
    );
  });
  it('isolates sessions by OIDC client and retains existing web sessions', () => {
    expect(sessionMatchesClient({}, 'taleshelf-web', true)).toBe(true);
    expect(sessionMatchesClient({}, 'taleshelf-support', false)).toBe(false);
    expect(sessionMatchesClient({ clientId: 'taleshelf-web' }, 'taleshelf-support', false)).toBe(
      false,
    );
    expect(sessionMatchesClient({ clientId: 'taleshelf-support' }, 'taleshelf-web', true)).toBe(
      false,
    );
    expect(
      sessionMatchesClient({ clientId: 'taleshelf-support' }, 'taleshelf-support', false),
    ).toBe(true);
  });
  it('rejects executable and protocol-relative Markdown links', () => {
    for (const href of [
      'javascript:alert(1)',
      'data:text/html,x',
      '//example.com',
      'file:///private',
    ])
      expect(safeMarkdownHref(href)).toBeNull();
    expect(safeMarkdownHref('https://example.com/help')).toBe('https://example.com/help');
    expect(safeMarkdownHref('/ideas/123')).toBe('/ideas/123');
  });
});
