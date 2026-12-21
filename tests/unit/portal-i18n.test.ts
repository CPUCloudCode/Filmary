import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as contracts from '../../packages/contracts/src/support';
import { en } from '../../packages/portal/src/i18n-en';
import { translate } from '../../packages/portal/src/i18n';
import { resolvePortalLocale } from '../../packages/portal/src/locale';
import { markdownToHtml } from '../../packages/portal/src/rich-text';

const portalDir = 'packages/portal/src';

/** German texts passed to t('…') as a plain literal. */
function literalKeys() {
  const keys = new Set<string>();
  for (const file of readdirSync(portalDir).filter((name) => /\.tsx?$/.test(name))) {
    const source = readFileSync(join(portalDir, file), 'utf8');
    for (const match of source.matchAll(/(?<![\w.])t\(\s*'((?:[^'\\]|\\.)*)'/g))
      keys.add(match[1]!.replace(/\\'/g, "'"));
  }
  return [...keys];
}

describe('support portal languages', () => {
  it('translates every portal text and label into English', () => {
    const tables = [
      contracts.ticketStatusLabels,
      contracts.ticketPriorityLabels,
      contracts.ticketCategoryLabels,
      contracts.ideaStatusLabels,
      contracts.ideaStatusDescriptions,
      contracts.staffRoleLabels,
      contracts.sanctionKindLabels,
      contracts.reportReasonLabels,
      contracts.staffAreaLabels,
    ].flatMap((table) => Object.values(table));
    const labels = contracts.sanctionDurations.map((duration) => duration.label);
    const missing = [...literalKeys(), ...tables, ...labels].filter((key) => !(key in en));
    expect(missing).toEqual([]);
  });

  it('keeps placeholders intact in every translation', () => {
    const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
    const broken = Object.entries(en).filter(([key, value]) => names(key) !== names(value));
    expect(broken).toEqual([]);
  });

  it('falls back to German and fills placeholders', () => {
    expect(translate('en', 'Speichern')).toBe('Save');
    expect(translate('de', 'Speichern')).toBe('Speichern');
    expect(translate('en', 'Noch unübersetzt')).toBe('Noch unübersetzt');
    expect(translate('en', 'Seite {page}', { page: 3 })).toBe('Page 3');
  });

  it('follows the shared Taleshelf language cookie, then the browser', () => {
    expect(resolvePortalLocale('en', 'de-DE')).toBe('en');
    expect(resolvePortalLocale(undefined, 'en-US,en;q=0.8')).toBe('en');
    expect(resolvePortalLocale(undefined, 'fr-FR')).toBe('en');
    expect(resolvePortalLocale('xx', 'de-AT')).toBe('de');
    expect(resolvePortalLocale(undefined, null)).toBe('de');
  });
});

describe('FAQ rich text', () => {
  it('turns stored Markdown into editable HTML without trusting the input', () => {
    const html = markdownToHtml('## Titel\n\n**fett** und *kursiv* <script>x</script>\n\n- a\n- b');
    expect(html).toContain('<h2>Titel</h2>');
    expect(html).toContain('<strong>fett</strong>');
    expect(html).toContain('<em>kursiv</em>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<ul><li>a</li><li>b</li></ul>');
  });
});
