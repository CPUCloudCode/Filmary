import { Controller, Get, Inject, Injectable, Module, Param, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Redis } from 'ioredis';
import type { AppDownloads } from '@taleshelf/contracts';
import { CACHE, ENV, LOG, type Environment, type Logger } from '../platform.js';
import {
  desktopUpdate,
  downloadRelease,
  latestAppRelease,
  parseChecksums,
  updateBundle,
  type GithubRelease,
} from './releases.js';

const CACHE_KEY = 'apps:release';
const CACHE_SECONDS = 15 * 60;
/** Kept without expiry: GitHub hiccups or rate limits fall back to the last good answer. */
const LAST_GOOD_KEY = 'apps:release:last';

type CachedRelease = {
  release: GithubRelease | null;
  checksums: [string, string][];
  /** Contents of the updater signatures (`<bundle>.sig`), by bundle name. */
  signatures: Record<string, string>;
};

/**
 * App files from the public GitHub releases (`v<version>` or shell-only `apps-v<version>`). Only
 * public release metadata is read; downloads go straight to GitHub. Nothing personal leaves the
 * server.
 */
@Injectable()
export class AppReleases {
  private pending?: Promise<CachedRelease>;
  constructor(
    @Inject(ENV) private readonly env: Environment,
    @Inject(CACHE) private readonly redis: Redis,
    @Inject(LOG) private readonly log: Logger,
  ) {}

  private async fetchText(url: string, accept = 'application/octet-stream') {
    const response = await fetch(url, {
      headers: { accept, 'user-agent': 'Taleshelf-App-Releases' },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('GitHub answered ' + response.status);
    return response.text();
  }

  private async load(): Promise<CachedRelease> {
    const repo = this.env.APP_RELEASES_REPO;
    if (!repo) return { release: null, checksums: [], signatures: {} };
    const releases = JSON.parse(
      await this.fetchText(
        'https://api.github.com/repos/' + repo + '/releases?per_page=30',
        'application/vnd.github+json',
      ),
    ) as GithubRelease[];
    const release = latestAppRelease(releases);
    if (!release) return { release: null, checksums: [], signatures: {} };
    const sums = release.assets.find((asset) => asset.name === 'SHA256SUMS.txt');
    const checksums = sums
      ? [...parseChecksums(await this.fetchText(sums.browser_download_url))]
      : [];
    const signatures: Record<string, string> = {};
    for (const asset of release.assets.filter((item) => item.name.endsWith('.sig')).slice(0, 8))
      signatures[asset.name.slice(0, -4)] = (
        await this.fetchText(asset.browser_download_url)
      ).slice(0, 4096);
    return { release, checksums, signatures };
  }

  async current(): Promise<CachedRelease> {
    const cached = await this.redis.get(CACHE_KEY).catch(() => null);
    if (cached) return JSON.parse(cached) as CachedRelease;
    this.pending ??= this.load()
      .then(async (value) => {
        const raw = JSON.stringify(value);
        await this.redis.set(CACHE_KEY, raw, 'EX', CACHE_SECONDS).catch(() => undefined);
        await this.redis.set(LAST_GOOD_KEY, raw).catch(() => undefined);
        return value;
      })
      .catch(async () => {
        this.log.warn('App releases unavailable; using the last known state');
        const last = await this.redis.get(LAST_GOOD_KEY).catch(() => null);
        const value: CachedRelease = last
          ? (JSON.parse(last) as CachedRelease)
          : { release: null, checksums: [], signatures: {} };
        // Retry sooner than after a successful load.
        await this.redis.set(CACHE_KEY, JSON.stringify(value), 'EX', 120).catch(() => undefined);
        return value;
      })
      .finally(() => {
        this.pending = undefined;
      });
    return this.pending;
  }

  async downloads(): Promise<AppDownloads> {
    const { release, checksums } = await this.current();
    const stores: AppDownloads['stores'] = {};
    if (this.env.APP_STORE_URL) stores.appStore = this.env.APP_STORE_URL;
    if (this.env.PLAY_STORE_URL) stores.playStore = this.env.PLAY_STORE_URL;
    if (this.env.MS_STORE_URL) stores.microsoftStore = this.env.MS_STORE_URL;
    if (this.env.FLATHUB_URL) stores.flathub = this.env.FLATHUB_URL;
    return {
      release: release ? downloadRelease(release, new Map(checksums)) : null,
      stores,
      minimumShellVersion: this.env.APP_MIN_SHELL_VERSION || null,
    };
  }
}

@ApiTags('Apps')
@Controller('apps')
class AppsController {
  constructor(@Inject(AppReleases) private readonly releases: AppReleases) {}

  /** Public: store listings and the latest direct downloads with size and SHA-256. */
  @Get('downloads')
  downloads() {
    return this.releases.downloads();
  }

  /**
   * Update endpoint of the desktop shell (Tauri updater, dynamic server). Runs through the API
   * instead of GitHub's "latest" redirect, so web and app releases stay independent and a bad
   * release can be withdrawn by deleting or un-publishing it.
   */
  @Get('desktop/update/:target/:arch/:current')
  async desktopUpdate(
    @Param('target') target: string,
    @Param('arch') arch: string,
    @Param('current') current: string,
    @Res() res: Response,
  ) {
    res.setHeader('cache-control', 'no-store');
    if (!/^\d+\.\d+\.\d+$/.test(current)) return res.status(204).end();
    const { release, signatures } = await this.releases.current();
    const files = release && updateBundle(release, target, arch);
    const signature = files && signatures[files.bundle.name];
    const update =
      release &&
      files &&
      signature &&
      desktopUpdate(release, files.bundle.browser_download_url, signature, current);
    if (!update) return res.status(204).end();
    return res.json(update);
  }
}

@Module({ controllers: [AppsController], providers: [AppReleases] })
export class AppsModule {}
