import { describe, expect, it } from 'vitest';
import {
  developerClientInput,
  developerRedirectProblem,
  validDeveloperRedirect,
} from '../../packages/contracts/src/index.js';

describe('developer callback URLs', () => {
  it('accepts HTTPS everywhere and HTTP only on textual loopback hosts in DEV', () => {
    expect(validDeveloperRedirect('https://app.example/callback', 'PROD')).toBe(true);
    expect(validDeveloperRedirect('http://localhost:3000/cb?source=x', 'DEV')).toBe(true);
    expect(validDeveloperRedirect('http://127.0.0.1:49153/cb', 'DEV')).toBe(true);
    expect(validDeveloperRedirect('http://[::1]/cb', 'DEV')).toBe(true);
    expect(validDeveloperRedirect('http://localhost:3000/cb', 'PROD')).toBe(false);
    expect(validDeveloperRedirect('http://0x7f000001/cb', 'DEV')).toBe(false);
    expect(validDeveloperRedirect('http://example.com/cb', 'DEV')).toBe(false);
  });

  it('names the problem of a rejected line', () => {
    expect(developerRedirectProblem('https://app.example/cb', 'PROD')).toBeNull();
    expect(developerRedirectProblem('http://example.com/cb', 'DEV')).toBe('https');
    expect(developerRedirectProblem('http://localhost/cb', 'PROD')).toBe('https');
    expect(developerRedirectProblem('https://app.example/cb?state=1', 'PROD')).toBe('reserved');
    expect(developerRedirectProblem('https://app.example/cb#done', 'PROD')).toBe('format');
    expect(developerRedirectProblem('https://user@app.example/cb', 'PROD')).toBe('format');
    expect(developerRedirectProblem('https://*.example/cb', 'PROD')).toBe('format');
    expect(developerRedirectProblem('app.example/cb', 'PROD')).toBe('format');
    expect(developerRedirectProblem('myapp://callback', 'DEV')).toBe('format');
  });

  it('requires unique callbacks and scopes for a registration', () => {
    const base = {
      name: 'Fixture',
      environment: 'DEV',
      type: 'PUBLIC',
      redirectUris: ['http://localhost/cb'],
      scopes: ['library:read'],
    } as const;
    expect(developerClientInput.safeParse(base).success).toBe(true);
    expect(
      developerClientInput.safeParse({
        ...base,
        redirectUris: [...base.redirectUris, 'http://localhost/cb'],
      }).success,
    ).toBe(false);
    expect(developerClientInput.safeParse({ ...base, scopes: [] }).success).toBe(false);
    expect(developerClientInput.safeParse({ ...base, name: 'A​B' }).success).toBe(false);
  });
});
