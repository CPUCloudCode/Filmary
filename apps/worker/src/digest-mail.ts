import { renderMailLayout } from '@taleshelf/utils';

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
    html: renderMailLayout({
      locale,
      origin: input.origin,
      title: subject,
      preview: shown.join(', '),
      body: [{ text: intro }, { list: lines }],
      cta: { label: text.cta, url: link },
      footer: text.footer,
      footerLink: { label: text.settings, url: settings },
    }),
  };
}
