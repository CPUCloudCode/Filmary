import type { Locale } from '@taleshelf/contracts';

/** One calendar entry: all-day (`day`) or timed (`start` + `minutes`). */
export interface IcalEvent {
  uid: string;
  summary: string;
  description: string;
  url: string;
  day?: string;
  start?: Date;
  minutes?: number;
}

const labels = {
  de: {
    name: 'TaleShelf · Watch-Kalender',
    description: 'Kommende Folgen und Filmstarts aus deiner TaleShelf-Bibliothek',
    premiere: 'Serienpremiere',
    seasonPremiere: 'Staffelpremiere',
    finale: 'Staffelfinale',
    cinema: 'Kinostart',
    digital: 'Digital-Start',
    release: 'Veröffentlichung',
    dateOnly: 'Uhrzeit unbekannt; Datum laut TMDB.',
    timeSource: 'Uhrzeit laut TVmaze.',
    party: 'Watch-Abend',
    partyHost: 'Eingeladen von {name}',
    cinemaVisit: 'Kinobesuch',
    planned: 'Geplant',
  },
  en: {
    name: 'TaleShelf · Watch calendar',
    description: 'Upcoming episodes and film releases from your TaleShelf library',
    premiere: 'Series premiere',
    seasonPremiere: 'Season premiere',
    finale: 'Season finale',
    cinema: 'In cinemas',
    digital: 'Digital release',
    release: 'Release',
    dateOnly: 'Time unknown; date from TMDB.',
    timeSource: 'Time from TVmaze.',
    party: 'Watch night',
    partyHost: 'Invited by {name}',
    cinemaVisit: 'Cinema trip',
    planned: 'Planned',
  },
  fr: {
    name: 'TaleShelf · Calendrier',
    description: 'Prochains épisodes et sorties de films de ta bibliothèque TaleShelf',
    premiere: 'Première de la série',
    seasonPremiere: 'Début de saison',
    finale: 'Fin de saison',
    cinema: 'Au cinéma',
    digital: 'Sortie numérique',
    release: 'Sortie',
    dateOnly: 'Heure inconnue ; date selon TMDB.',
    timeSource: 'Heure selon TVmaze.',
    party: 'Soirée ciné',
    partyHost: 'Invitation de {name}',
    cinemaVisit: 'Sortie ciné',
    planned: 'Prévu',
  },
  es: {
    name: 'TaleShelf · Calendario',
    description: 'Próximos episodios y estrenos de películas de tu biblioteca de TaleShelf',
    premiere: 'Estreno de la serie',
    seasonPremiere: 'Estreno de temporada',
    finale: 'Final de temporada',
    cinema: 'En cines',
    digital: 'Estreno digital',
    release: 'Estreno',
    dateOnly: 'Hora desconocida; fecha según TMDB.',
    timeSource: 'Hora según TVmaze.',
    party: 'Noche de cine',
    partyHost: 'Invitación de {name}',
    cinemaVisit: 'Ida al cine',
    planned: 'Planeado',
  },
  it: {
    name: 'TaleShelf · Calendario',
    description: 'Prossimi episodi e uscite di film dalla tua libreria TaleShelf',
    premiere: 'Prima della serie',
    seasonPremiere: 'Prima di stagione',
    finale: 'Finale di stagione',
    cinema: 'Al cinema',
    digital: 'Uscita digitale',
    release: 'Uscita',
    dateOnly: 'Ora sconosciuta; data secondo TMDB.',
    timeSource: 'Ora secondo TVmaze.',
    party: 'Serata film',
    partyHost: 'Invito di {name}',
    cinemaVisit: 'Al cinema insieme',
    planned: 'Pianificato',
  },
} satisfies Record<Locale, Record<string, string>>;
export type IcalLabels = (typeof labels)['de'];
export const icalLabels = (locale: string): IcalLabels =>
  labels[(locale in labels ? locale : 'de') as Locale];

/** RFC 5545 TEXT escaping. */
export function escapeText(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}
/** Folds a content line at 75 octets without splitting UTF-8 sequences. */
export function foldLine(line: string) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const length = encoder.encode(char).length;
    // Continuation lines start with a space, which counts towards their 75 octets.
    const limit = parts.length ? 74 : 75;
    if (size + length > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += length;
  }
  parts.push(current);
  return parts.join('\r\n ');
}
const stamp = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const compactDay = (day: string) => day.replace(/-/g, '');
const nextDay = (day: string) =>
  new Date(Date.parse(day + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);

export function buildCalendar(events: IcalEvent[], locale: string, now = new Date()) {
  const text = icalLabels(locale);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TaleShelf//Watch calendar//' + locale.toUpperCase(),
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:' + escapeText(text.name),
    'X-WR-CALDESC:' + escapeText(text.description),
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  for (const event of events) {
    lines.push('BEGIN:VEVENT', 'UID:' + event.uid, 'DTSTAMP:' + stamp(now));
    if (event.start) {
      const end = new Date(event.start.getTime() + Math.max(5, event.minutes ?? 30) * 60_000);
      lines.push('DTSTART:' + stamp(event.start), 'DTEND:' + stamp(end));
    } else if (event.day) {
      lines.push(
        'DTSTART;VALUE=DATE:' + compactDay(event.day),
        'DTEND;VALUE=DATE:' + compactDay(nextDay(event.day)),
      );
    }
    lines.push(
      'SUMMARY:' + escapeText(event.summary),
      'DESCRIPTION:' + escapeText(event.description),
      'URL:' + event.url,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
