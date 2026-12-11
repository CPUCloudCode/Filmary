import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

// React lives in the web app; load that same instance the component renders with.
const fromWeb = createRequire(new URL('../../apps/web/package.json', import.meta.url));
const { createElement } = fromWeb('react') as typeof import('react');
const { renderToStaticMarkup } = fromWeb('react-dom/server') as typeof import('react-dom/server');

// The renderer only needs translated labels; the real i18n module pulls in Next.js routing.
vi.mock('../../apps/web/src/i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
const { Markdown } = await import('../../apps/web/src/components/shared/media/markdown.js');
const render = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));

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
  it('autolinks bare URLs without trailing punctuation', () => {
    const html = render('Battle here: https://moviebattle.io/battles/754e2a7e.');
    expect(html).toContain('href="https://moviebattle.io/battles/754e2a7e"');
    expect(html).toContain('rel="noopener noreferrer nofollow ugc"');
  });
});
