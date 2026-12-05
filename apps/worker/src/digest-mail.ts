/** The daily episode reminder as an e-mail (text and HTML), in the recipient's language. */
export type DigestMail = { to: string; subject: string; text: string; html: string };
type Locale = 'de' | 'en' | 'fr' | 'es' | 'it';

const copy: Record<
  Locale,
  {
    subject: [string, string];
    intro: [string, string];
    more: string;
    cta: string;
    footer: string;
    settings: string;
  }
> = {
  de: {
    subject: [
      'Heute läuft {count} neue Folge deiner Serien',
      'Heute laufen {count} neue Folgen deiner Serien',
    ],
    intro: ['Neu heute:', 'Neu heute aus {series} Serien:'],
    more: 'und {count} weitere',
    cta: 'Zum Kalender',
    footer:
      'Du bekommst diese Mail, weil du die tägliche Erinnerung per E-Mail eingeschaltet hast.',
    settings: 'Benachrichtigungen ändern',
  },
  en: {
    subject: [
      '{count} new episode of your shows airs today',
      '{count} new episodes of your shows air today',
    ],
    intro: ['New today:', 'New today from {series} shows:'],
    more: 'and {count} more',
    cta: 'Open calendar',
    footer: 'You get this mail because you switched on the daily reminder by e-mail.',
    settings: 'Change notifications',
  },
  fr: {
    subject: [
      '{count} nouvel épisode de tes séries est diffusé aujourd’hui',
      '{count} nouveaux épisodes de tes séries sont diffusés aujourd’hui',
    ],
    intro: ['Nouveau aujourd’hui :', 'Nouveau aujourd’hui, de {series} séries :'],
    more: 'et {count} autres',
    cta: 'Ouvrir le calendrier',
    footer: 'Tu reçois ce mail parce que tu as activé le rappel quotidien par e-mail.',
    settings: 'Modifier les notifications',
  },
  es: {
    subject: [
      'Hoy se emite {count} episodio nuevo de tus series',
      'Hoy se emiten {count} episodios nuevos de tus series',
    ],
    intro: ['Nuevo hoy:', 'Nuevo hoy de {series} series:'],
    more: 'y {count} más',
    cta: 'Abrir el calendario',
    footer: 'Recibes este correo porque activaste el recordatorio diario por correo.',
    settings: 'Cambiar notificaciones',
  },
  it: {
    subject: [
      'Oggi esce {count} nuovo episodio delle tue serie',
      'Oggi escono {count} nuovi episodi delle tue serie',
    ],
    intro: ['Novità di oggi:', 'Novità di oggi da {series} serie:'],
    more: 'e altre {count}',
    cta: 'Apri il calendario',
    footer: 'Ricevi questa e-mail perché hai attivato il promemoria giornaliero via e-mail.',
    settings: 'Modifica notifiche',
  },
};

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
/** Titles come from TMDB; keep them on one line and short in mail headers and bodies. */
const plain = (value: string) =>
  value
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 120);

export function renderDigestMail(input: {
  to: string;
  locale: string;
  episodes: number;
  series: number;
  titles: string[];
  origin: string;
}): DigestMail {
  const locale: Locale = input.locale in copy ? (input.locale as Locale) : 'de';
  const text = copy[locale];
  const one = input.episodes === 1;
  const subject = text.subject[one ? 0 : 1].replace('{count}', String(input.episodes));
  const intro = text.intro[input.series === 1 ? 0 : 1].replace('{series}', String(input.series));
  const shown = input.titles.slice(0, 5).map(plain);
  const rest = input.titles.length - shown.length;
  const lines = [...shown, ...(rest > 0 ? [text.more.replace('{count}', String(rest))] : [])];
  const link = input.origin + '/calendar';
  const settings = input.origin + '/settings?section=notifications';
  return {
    to: input.to,
    subject,
    text: [
      intro,
      ...lines.map((line) => '• ' + line),
      '',
      text.cta + ': ' + link,
      '',
      '—',
      text.footer,
      text.settings + ': ' + settings,
    ].join('\n'),
    html: `<!doctype html><html lang="${locale}"><body style="margin:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#15161b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px">
<tr><td style="font-size:20px;font-weight:800;letter-spacing:-0.02em">filmary<span style="color:#6e5bf0">.</span></td></tr>
<tr><td style="padding-top:18px;font-size:17px;font-weight:700">${escapeHtml(subject)}</td></tr>
<tr><td style="padding-top:8px;font-size:15px;line-height:1.55;color:#3d3f4a">${escapeHtml(intro)}<ul style="margin:8px 0 0;padding-left:20px">${lines
      .map((line) => '<li>' + escapeHtml(line) + '</li>')
      .join('')}</ul></td></tr>
<tr><td style="padding-top:22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#6e5bf0;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px">${escapeHtml(text.cta)}</a></td></tr>
<tr><td style="padding-top:26px;font-size:12.5px;line-height:1.5;color:#6b6e7b">${escapeHtml(text.footer)} <a href="${escapeHtml(settings)}" style="color:#5a46e0">${escapeHtml(text.settings)}</a></td></tr>
</table></td></tr></table></body></html>`,
  };
}
