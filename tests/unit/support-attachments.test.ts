import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import {
  attachmentName,
  attachmentType,
  pdfIsInert,
} from '../../apps/api/src/support/attachments.js';

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  Buffer.from('IHDR'),
  Buffer.from([0, 0, 0, 64, 0, 0, 0, 48]),
  Buffer.alloc(16),
]);

describe('support attachments', () => {
  it('accepts a file only when its bytes match the declared type', () => {
    expect(attachmentType(png, 'image/png')).toBe('image/png');
    expect(attachmentType(png, 'image/jpeg')).toBeNull();
    expect(attachmentType(Buffer.from('%PDF-1.7\n...'), 'application/pdf')).toBe('application/pdf');
    expect(attachmentType(Buffer.from('<html>'), 'application/pdf')).toBeNull();
    expect(attachmentType(Buffer.from('<svg/>'), 'image/svg+xml')).toBeNull();
    expect(attachmentType(Buffer.from('<p>hi</p>'), 'text/html')).toBeNull();
  });

  it('takes text only as UTF-8 without control characters', () => {
    expect(attachmentType(Buffer.from('Fehler um 12:03\r\n\tZeile 2 – ä'), 'text/plain')).toBe(
      'text/plain',
    );
    expect(
      attachmentType(Buffer.from('text/plain; charset=utf-8'), 'text/plain; charset=utf-8'),
    ).toBe('text/plain');
    expect(attachmentType(Buffer.from([0x61, 0x00, 0x62]), 'text/plain')).toBeNull();
    expect(attachmentType(Buffer.from([0xc3, 0x28]), 'text/plain')).toBeNull();
  });

  it('keeps a readable file name with an extension that fits the type', () => {
    expect(attachmentName('C:\\Users\\me\\Screenshot 2026.png', 'image/png')).toBe(
      'Screenshot 2026.png',
    );
    expect(attachmentName('../../etc/passwd', 'text/plain')).toBe('passwd.txt');
    expect(attachmentName('bericht.exe', 'application/pdf')).toBe('bericht.pdf');
    expect(attachmentName('"<a>".log', 'text/plain')).toBe('a.log');
    expect(attachmentName('...', 'image/webp')).toBe('Bild.webp');
    expect(attachmentName('x'.repeat(300) + '.jpg', 'image/jpeg').length).toBe(120);
  });

  it('keeps comma-separated text as plain text, never as a spreadsheet file', () => {
    expect(attachmentName('export.csv', 'text/plain')).toBe('export.txt');
    expect(attachmentName('server.log', 'text/plain')).toBe('server.log');
  });

  describe('PDF active content', () => {
    const stream = (dictionary: string, body: Buffer) =>
      Buffer.concat([
        Buffer.from(`4 0 obj\n<< ${dictionary} /Length ${body.length} >>\nstream\n`, 'latin1'),
        body,
        Buffer.from('\nendstream\nendobj\n', 'latin1'),
      ]);
    const pdf = (...parts: (string | Buffer)[]) =>
      Buffer.concat([
        Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'),
        ...parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : part)),
        Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n'),
      ]);
    const page = stream('/Filter /FlateDecode', deflateSync('BT /F1 12 Tf (Hallo) Tj ET'));

    it('accepts an ordinary document with text and images', () => {
      // Random image bytes may contain "/JS" and must not count as names.
      const photo = Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        Buffer.from(' /JS /Launch '),
        Buffer.alloc(64, 7),
      ]);
      expect(pdfIsInert(pdf(page, stream('/Subtype /Image /Filter /DCTDecode', photo)))).toBe(true);
    });
    it('accepts ordinary compressed object and cross-reference streams', () => {
      const objects = deflateSync(
        '5 0 6 60 << /Type /Page /Parent 2 0 R /Annots [6 0 R] >> << /Subtype /Link /A << /S /URI /URI (https://taleshelf.app) >> >>',
      );
      const xref = deflateSync(Buffer.from([1, 0, 0x10, 0, 1, 0x02, 0x40, 0, 2, 0, 5, 1]));
      expect(
        pdfIsInert(
          pdf(
            page,
            stream('/Type /ObjStm /N 2 /First 8 /Filter /FlateDecode', objects),
            stream(
              '/Type /XRef /W [1 2 1] /Filter /FlateDecode /DecodeParms << /Columns 4 /Predictor 12 >>',
              xref,
            ),
          ),
        ),
      ).toBe(true);
    });
    it('refuses scripts, launch actions and embedded files in plain objects', () => {
      expect(pdfIsInert(pdf('5 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\nendobj\n'))).toBe(
        false,
      );
      expect(pdfIsInert(pdf('5 0 obj\n<< /S /Launch /F (cmd.exe) >>\nendobj\n'))).toBe(false);
      expect(pdfIsInert(pdf('5 0 obj\n<< /Names << /EmbeddedFiles 6 0 R >> >>\nendobj\n'))).toBe(
        false,
      );
    });
    it('resolves escaped names', () => {
      expect(pdfIsInert(pdf('5 0 obj\n<< /S /J#61vaScript /J#53 (x) >>\nendobj\n'))).toBe(false);
    });
    it('looks inside compressed object streams', () => {
      const hidden = deflateSync('5 0 << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>');
      expect(
        pdfIsInert(pdf(page, stream('/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode', hidden))),
      ).toBe(false);
      expect(pdfIsInert(pdf(page, stream('/Type /ObjStm /Filter [/Fl]', hidden)))).toBe(false);
    });
    it('refuses what it cannot check', () => {
      expect(pdfIsInert(pdf('trailer\n<< /Encrypt 9 0 R >>\n'))).toBe(false);
      expect(
        pdfIsInert(pdf(stream('/Filter [/ASCII85Decode /FlateDecode]', Buffer.from('abc~>')))),
      ).toBe(false);
      expect(pdfIsInert(pdf(stream('/Filter /FlateDecode', Buffer.from('not compressed'))))).toBe(
        false,
      );
      expect(pdfIsInert(pdf('4 0 obj\n<< /Length 5 >>\nstream\nnever ends'))).toBe(false);
    });
  });
});
