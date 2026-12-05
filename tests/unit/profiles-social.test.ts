import { describe, expect, it } from 'vitest';
import {
  scoreFromScale,
  scoreSteps,
  scoreToScale,
  type ScoreFormat,
} from '../../packages/contracts/src/index.js';
import { imageInfo } from '../../apps/api/src/profile/image.js';

describe('rating scales', () => {
  it('converts every scale onto the shared 1–100 storage and back', () => {
    const cases: [ScoreFormat, number, number][] = [
      ['POINT_100', 87, 87],
      ['POINT_10_DECIMAL', 8.7, 87],
      ['POINT_10', 9, 90],
      ['POINT_5_DECIMAL', 4.5, 90],
      ['POINT_5', 4, 80],
    ];
    for (const [format, value, stored] of cases) {
      expect(scoreFromScale(value, format), format).toBe(stored);
      expect(scoreToScale(stored, format), format).toBe(value);
    }
  });
  it('rounds stored scores to the step of the chosen scale', () => {
    expect(scoreToScale(87, 'POINT_10')).toBe(9);
    expect(scoreToScale(87, 'POINT_5_DECIMAL')).toBe(4.5);
    expect(scoreToScale(87, 'POINT_5')).toBe(4);
    expect(scoreToScale(1, 'POINT_5')).toBe(1);
    expect(scoreToScale(100, 'POINT_10_DECIMAL')).toBe(10);
  });
  it('lists the selectable values of each scale', () => {
    expect(scoreSteps('POINT_5')).toEqual([1, 2, 3, 4, 5]);
    expect(scoreSteps('POINT_5_DECIMAL')).toHaveLength(10);
    expect(scoreSteps('POINT_5_DECIMAL')[0]).toBe(0.5);
    expect(scoreSteps('POINT_10_DECIMAL').at(-1)).toBe(10);
    expect(scoreSteps('POINT_100')).toHaveLength(100);
  });
  it('keeps means comparable between people with different scales', () => {
    // Two people rate the same title "very good" on their own scale.
    const a = scoreFromScale(4.5, 'POINT_5_DECIMAL');
    const b = scoreFromScale(9, 'POINT_10');
    expect(a).toBe(b);
  });
});

describe('profile image validation', () => {
  function png(width: number, height: number) {
    const data = Buffer.alloc(40);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data);
    data.write('IHDR', 12, 'latin1');
    data.writeUInt32BE(width, 16);
    data.writeUInt32BE(height, 20);
    return data;
  }
  function jpeg(width: number, height: number) {
    // SOI, APP0 (length 16), SOF0 with height/width.
    const app0 = Buffer.alloc(18);
    app0.writeUInt16BE(0xffe0, 0);
    app0.writeUInt16BE(16, 2);
    const sof = Buffer.alloc(19);
    sof.writeUInt16BE(0xffc0, 0);
    sof.writeUInt16BE(17, 2);
    sof[4] = 8;
    sof.writeUInt16BE(height, 5);
    sof.writeUInt16BE(width, 7);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(8)]);
  }
  function webp(width: number, height: number) {
    const data = Buffer.alloc(40);
    data.write('RIFF', 0, 'latin1');
    data.write('WEBP', 8, 'latin1');
    data.write('VP8X', 12, 'latin1');
    data.writeUIntLE(width - 1, 24, 3);
    data.writeUIntLE(height - 1, 27, 3);
    return data;
  }
  it('reads type and size from PNG, JPEG and WebP headers', () => {
    expect(imageInfo(png(512, 512))).toEqual({ mime: 'image/png', width: 512, height: 512 });
    expect(imageInfo(jpeg(1800, 450))).toEqual({ mime: 'image/jpeg', width: 1800, height: 450 });
    expect(imageInfo(webp(1800, 450))).toEqual({ mime: 'image/webp', width: 1800, height: 450 });
  });
  it('rejects everything that is not one of the three formats', () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const html = Buffer.from('<!doctype html><html><body>hello there, this is html</body></html>');
    expect(imageInfo(svg)).toBeNull();
    expect(imageInfo(html)).toBeNull();
    expect(imageInfo(Buffer.alloc(10))).toBeNull();
  });
});
