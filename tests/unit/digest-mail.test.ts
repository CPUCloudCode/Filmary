import { describe, expect, it } from 'vitest';
import { renderDigestMail } from '../../apps/worker/src/digest-mail.js';

describe('daily reminder e-mail', () => {
  it('names the count, lists the series and links to calendar and settings', () => {
    const mail = renderDigestMail({
      to: 'a@example.test',
      locale: 'de',
      episodes: 3,
      series: 2,
      titles: ['Severance', 'The Bear'],
      origin: 'https://taleshelf.example',
    });
    expect(mail.subject).toBe('Heute laufen 3 neue Folgen deiner Serien');
    expect(mail.text).toContain('• Severance');
    expect(mail.text).toContain('https://taleshelf.example/calendar');
    expect(mail.text).toContain('https://taleshelf.example/settings?section=notifications');
    expect(mail.html).toContain('<li>The Bear</li>');
  });
  it('uses the singular, escapes titles and falls back to German', () => {
    const mail = renderDigestMail({
      to: 'a@example.test',
      locale: 'xx',
      episodes: 1,
      series: 1,
      titles: ['<script>alert(1)</script>\nX'],
      origin: 'https://taleshelf.example',
    });
    expect(mail.subject).toBe('Heute läuft 1 neue Folge deiner Serien');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(mail.text).not.toContain('\n• X');
  });
  it('shows at most five titles and counts the rest', () => {
    const mail = renderDigestMail({
      to: 'a@example.test',
      locale: 'en',
      episodes: 7,
      series: 7,
      titles: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
      origin: 'https://taleshelf.example',
    });
    expect(mail.subject).toBe('7 new episodes of your shows air today');
    expect(mail.text).toContain('and 2 more');
    expect(mail.text).not.toContain('• F');
  });
});
