import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAIL_BANNER, MAIL_STYLES, renderMailLayout } from '../../packages/utils/src/mail.js';

const theme = new URL('../../apps/identity/themes/taleshelf/email/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, theme), 'utf8');
const mail = {
  locale: 'en',
  origin: 'https://taleshelf.example',
  title: 'A <b>title</b>',
  body: [{ text: 'Hello & welcome' }, { list: ['"One"', '<two>'] }, { code: '123456' }],
  cta: { label: 'Open', url: 'https://taleshelf.example/x?a=1&b=2' },
  notes: ['Valid for 5 minutes'],
  footer: 'Why you get this.',
  footerLink: { label: 'Settings', url: 'https://taleshelf.example/settings' },
};

describe('e-mail layout', () => {
  it('escapes every text and address', () => {
    const html = renderMailLayout(mail);
    expect(html).toContain('A &lt;b&gt;title&lt;/b&gt;');
    expect(html).toContain('Hello &amp; welcome');
    expect(html).toContain('<li>&quot;One&quot;</li><li>&lt;two&gt;</li>');
    expect(html).toContain('href="https://taleshelf.example/x?a=1&amp;b=2"');
    expect(html).not.toMatch(/<b>|<two>/);
  });
  it('loads one picture, the same for everyone, and names it when pictures are blocked', () => {
    const images = renderMailLayout(mail).match(/<img [^>]*>/g) ?? [];
    expect(images).toHaveLength(1);
    expect(images[0]).toContain('src="https://taleshelf.example' + MAIL_BANNER + '"');
    expect(images[0]).toContain('alt="Taleshelf"');
  });
  it('leaves out what a mail does not have', () => {
    const html = renderMailLayout({
      locale: 'en',
      origin: mail.origin,
      title: 'Only this',
      body: [{ text: 'Text' }],
    });
    expect(html).not.toContain('mso-padding-alt');
    expect(html).not.toContain('undefined');
  });
});

describe('e-mail theme of the login server', () => {
  const template = read('html/template.ftl');
  const languages = ['de', 'en', 'es', 'fr', 'it'];
  const messages = (language: string) =>
    new Map(
      read('messages/messages_' + language + '.properties')
        .split('\n')
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    );
  it('uses the same frame as the app', () => {
    expect(template).toContain('<style>' + MAIL_STYLES + '</style>');
    // Every element with its inline style, without the parts that hold the content.
    const frame = (html: string) =>
      new Set(
        (html.match(/<(?:body|table|td|img)\b[^>]*>/g) ?? []).map((tag) =>
          tag.replace('${properties.appUrl}', mail.origin),
        ),
      );
    const app = frame(renderMailLayout({ ...mail, body: [{ text: 'Text' }], notes: [] }));
    const login = frame(template);
    // The button sits in a table row in the app and in a block here.
    const own = '<td style="padding-top:24px">';
    expect([...app].filter((tag) => tag !== own && !login.has(tag))).toEqual([]);
  });
  it('has every text in every language, without quotes MessageFormat would swallow', () => {
    const keys = [...messages('en').keys()].sort();
    for (const language of languages) {
      const own = messages(language);
      expect([...own.keys()].sort()).toEqual(keys);
      for (const [key, text] of own) {
        expect(text, language + ' ' + key).not.toBe('');
        expect(text, language + ' ' + key).not.toContain("'");
      }
    }
  });
  it('uses only texts that exist and sends each mail as plain text as well', () => {
    const own = messages('en');
    const mails = readdirSync(new URL('html/', theme)).filter((name) => name !== 'template.ftl');
    expect(readdirSync(new URL('text/', theme)).sort()).toEqual(mails.sort());
    for (const name of mails)
      for (const kind of ['html/', 'text/'])
        for (const [, key] of read(kind + name).matchAll(/msg\("(mail\w+)"/g))
          expect(own.has(key!), kind + name + ' ' + key).toBe(true);
  });
});
