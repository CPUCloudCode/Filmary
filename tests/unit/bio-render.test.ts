import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

// React lives in the web app; load that same instance the component renders with.
const fromWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { createElement } = fromWeb('react') as typeof import('react');
const { renderToStaticMarkup } = fromWeb('react-dom/server') as typeof import('react-dom/server');

// The renderer only needs translated labels; the real i18n module pulls in Next.js routing.
vi.mock('../../apps/web/src/i18n', () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, string>) =>
      values ? key + ':' + Object.values(values).join() : key,
  }),
}));
const { Markdown } = await import('../../apps/web/src/components/shared/media/markdown.js');
/** As after the reader's choice to load external media (or in a preview of their own text). */
const render = (text: string) => renderToStaticMarkup(createElement(Markdown, { text, own: true }));
/** As someone sees it who has not chosen anything. */
const visit = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));

describe('bio rendering', () => {
  it('never turns text into markup or script', () => {
    const html = render('<script>alert(1)</script> <b onclick="x()">hi</b>');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<b ');
    expect(html).toContain('&lt;script&gt;');
  });
  it('drops unsafe links and image sources', () => {
    const html = render(
      '[x](javascript:alert(1)) ![y](http://insecure.example/a.png) <img src="javascript:1" onerror="x()">',
    );
    expect(html).not.toContain('href="javascript');
    expect(html).not.toContain('src="http://');
    expect(html).not.toContain('onerror');
  });
  it('renders linked https images without referrer and with a clamped width', () => {
    const html = render(
      'img220(https://i.example.org/a.gif) ![alt|50%](https://i.example.org/b.png)',
    );
    expect(html).toContain('src="https://i.example.org/a.gif"');
    expect(html).toContain('width:220px');
    expect(html).toContain('width:50%');
    expect(html.toLowerCase()).toContain('referrerpolicy="no-referrer"');
  });
  it('accepts AniList-style <img> tags as images only', () => {
    const html = render(
      '<img src="https://i.example.org/c.jpg" width="700" style="position:fixed">',
    );
    expect(html).toContain('src="https://i.example.org/c.jpg"');
    expect(html).toContain('width:700px');
    expect(html).not.toContain('position:fixed');
  });
  it('gates YouTube behind a click and supports centring, headings and lists', () => {
    const html = render(
      '# Hi\n\n~~~\n__centre__\n~~~\n\nyoutube(https://youtu.be/JzqWO5vTqvA)\n\n1. one\n2. two\n\n---',
    );
    expect(html).not.toContain('<iframe');
    expect(html).toContain('md-video-gate');
    expect(html).toContain('<h2>Hi</h2>');
    expect(html).toContain('class="md-center"');
    expect(html).toContain('<u>centre</u>');
    expect(html).toContain('<ol>');
    expect(html).toContain('<hr/>');
  });
  it('asks before images and videos of other servers, once per text', () => {
    const html = visit(
      'https://media.example.org/a.gif\n\n![Cat](https://i.example.net/b.png)\n\nvideo(https://v.example.com/c.mp4)',
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<video');
    expect(html.match(/class="md-gate"/g)).toHaveLength(1);
    expect(html).toContain(
      'media.gateTitle:media.example.org, i.example.net, v.example.com</strong>',
    );
    expect(html.match(/class="md-gate-small"/g)).toHaveLength(2);
    expect(html).toContain('Cat</span>');
  });
  it('never puts the question inside a link', () => {
    const html = visit(
      '[![x](https://i.example.org/a.png)](https://example.org) [see img(https://i.example.org/b.png)](https://example.org)',
    );
    expect(html).toContain('md-gate');
    expect(html).not.toContain('<a ');
    expect(render('[![x](https://i.example.org/a.png)](https://example.org)')).toMatch(
      /<a href="https:\/\/example\.org\/"[^>]*><img/,
    );
  });
  it('shows TMDB images at once, like everywhere else', () => {
    const html = visit('![Poster](https://image.tmdb.org/t/p/w342/a.jpg)');
    expect(html).toContain('src="https://image.tmdb.org/t/p/w342/a.jpg"');
    expect(html).not.toContain('md-gate');
    expect(visit('![x](https://image.tmdb.org.example.net/a.jpg)')).toContain('md-gate');
  });
  it('autolinks bare URLs without trailing punctuation', () => {
    const html = render('Battle here: https://moviebattle.io/battles/754e2a7e.');
    expect(html).toContain('href="https://moviebattle.io/battles/754e2a7e"');
    expect(html).toContain('rel="noopener noreferrer nofollow ugc"');
  });
});
