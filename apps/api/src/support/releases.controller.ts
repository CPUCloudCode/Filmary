import { Controller, Get } from '@nestjs/common';
import { APP_VERSION } from '@taleshelf/contracts';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

@Controller('releases')
export class ReleasesController {
  @Get() async releases() {
    const directory = resolve(
      process.cwd(),
      process.env.RELEASES_DIRECTORY ?? '../../docs/releases',
    );
    const files = await readdir(directory);
    const notes = await Promise.all(
      files
        .filter((f) => /^\d+\.\d+\.\d+\.md$/.test(f))
        .map(async (file) => ({
          version: file.slice(0, -3),
          markdown: await readFile(resolve(directory, file), 'utf8'),
        })),
    );
    notes.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
    return { version: APP_VERSION, releases: notes };
  }
}
