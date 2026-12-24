import { describe, expect, it, vi } from 'vitest';
import { planApps } from '../../scripts/app-release.mjs';

function release(tag: string, shell: string | null, options: object = {}) {
  const names = shell
    ? [
        `Taleshelf-${shell}.apk`,
        `Taleshelf_${shell}_x64-setup.exe`,
        `Taleshelf_${shell}_universal.dmg`,
        `Taleshelf_${shell}_amd64.AppImage`,
      ]
    : [];
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    published_at: '2026-12-22T00:00:00Z',
    assets: names.map((name) => ({ name })),
    ...options,
  };
}

const plan = (
  releases: ReturnType<typeof release>[],
  releaseVersion = '0.25.0',
  changedSince: (tag: string) => string[] = () => [],
) => planApps({ releases, shellVersion: '0.2.0', releaseVersion, changedSince });

describe('apps in a platform release', () => {
  it('builds a shell version that no release offers yet', () => {
    const changedSince = vi.fn(() => ['apps/desktop/package.json']);
    expect(plan([release('apps-v0.1.0', '0.1.0')], '0.25.0', changedSince).build).toBe(true);
    expect(changedSince).not.toHaveBeenCalled();
  });

  it('skips a published version and names its release', () => {
    expect(plan([release('v0.25.0-beta.1', null), release('apps-v0.2.0', '0.2.0')])).toEqual({
      build: false,
      tag: 'apps-v0.2.0',
    });
  });

  it('ignores drafts and releases without the files for every system', () => {
    const partial = release('v0.24.1', '0.2.0');
    partial.assets = partial.assets.filter((asset) => !asset.name.endsWith('.dmg'));
    expect(plan([release('v0.24.2', '0.2.0', { draft: true }), partial]).build).toBe(true);
  });

  it('accepts the apps of a pre-release only for another pre-release', () => {
    const beta = release('v0.25.0-beta.1', '0.2.0', { prerelease: true });
    expect(plan([beta], '0.25.0-beta.2')).toEqual({ build: false, tag: 'v0.25.0-beta.1' });
    expect(plan([beta], '0.25.0').build).toBe(true);
  });

  it('stops when the apps changed under a published version', () => {
    const changedSince = vi.fn(() => ['apps/mobile/package.json']);
    expect(() => plan([release('apps-v0.2.0', '0.2.0')], '0.25.0', changedSince)).toThrow(
      /shellVersion is still 0\.2\.0.*apps\/mobile\/package\.json/,
    );
    expect(changedSince).toHaveBeenCalledWith('apps-v0.2.0');
  });
});
