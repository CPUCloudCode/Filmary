import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { APP_VERSION } from '../../packages/contracts/src/support';

it('shows the newest release notes as the current version', () => {
  const versions = readdirSync('docs/releases')
    .filter((file) => /^\d+\.\d+\.\d+\.md$/.test(file))
    .map((file) => file.slice(0, -3))
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  // A release adds docs/releases/<version>.md and raises APP_VERSION together.
  expect(APP_VERSION).toBe(versions[0]);
});
