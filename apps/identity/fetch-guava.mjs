import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const artifact = 'com/google/guava/guava/33.7.2-jre/guava-33.7.2-jre.jar';
const sha256 = 'b530942257fb935f8b2cfaa5f8eb5bd59c555fd8e8d01b8ce98912e077ea606c';
const repositories = [
  'https://repo.maven.apache.org/maven2/',
  'https://maven-central.storage-download.googleapis.com/maven2/',
];

async function download() {
  for (const repository of repositories) {
    const url = new URL(artifact, repository);
    try {
      const response = await fetch(url, { signal: globalThis.AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(bytes).digest('hex') !== sha256)
        throw new Error('SHA-256 mismatch');
      return bytes;
    } catch (error) {
      console.warn('Guava download from ' + url.hostname + ' failed: ' + error.message);
    }
  }
  throw new Error('A verified Guava artifact could not be downloaded.');
}

await writeFile(process.argv[2], await download());
