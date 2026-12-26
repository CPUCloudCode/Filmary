'use client';
import {
  BASE_LANGUAGE,
  VIEWING_ROUTE_LIMITS as LIMITS,
  type Locale,
  type ViewingRouteNotes,
} from '@taleshelf/contracts';
import { useI18n } from '../../i18n';

/** Without languages nobody filled in. */
export const notesOf = (notes: ViewingRouteNotes): ViewingRouteNotes =>
  Object.fromEntries(
    Object.entries(notes).flatMap(([code, note]) => (note.trim() ? [[code, note.trim()]] : [])),
  );
/** What was typed as the original moves along when another language is picked for the route. */
export function moveNote(notes: ViewingRouteNotes, from: Locale, to: Locale): ViewingRouteNotes {
  const { [from]: note, [to]: taken, ...rest } = notes;
  return note && !taken?.trim() ? { ...rest, [to]: note } : notes;
}

/** The language of the form has no note yet, although there is one to translate. */
export function noteOpen(
  notes: ViewingRouteNotes,
  { language, tab, translated }: NoteLanguages,
): boolean {
  const typed = notesOf(notes);
  return (
    tab !== language &&
    !typed[tab] &&
    Object.keys(typed).length > 0 &&
    (tab === BASE_LANGUAGE || translated.includes(tab))
  );
}

export interface NoteLanguages {
  /** The original language of the route. */
  language: Locale;
  /** The language picked for the name and description: notes follow it. */
  tab: Locale;
  /** Languages the route has a name in. */
  translated: Locale[];
}

/**
 * The note on a step or the goal in the language that is open in the form. In a translation, the
 * original stands below the field.
 */
export function NoteField({
  title,
  notes,
  languages,
  placeholder,
  onChange,
}: {
  title: string;
  notes: ViewingRouteNotes;
  languages: NoteLanguages;
  placeholder: string;
  onChange: (notes: ViewingRouteNotes) => void;
}) {
  const { t, f } = useI18n();
  const { language, tab } = languages;
  const label = t('routes.note', { title });
  const original = tab === language ? '' : notes[language]?.trim();
  return (
    <div className="route-note">
      <label>
        {tab !== language && <span aria-hidden="true">{f.language(tab)}</span>}
        <input
          type="text"
          lang={tab}
          value={notes[tab] ?? ''}
          maxLength={LIMITS.note}
          onChange={(event) => onChange({ ...notes, [tab]: event.target.value })}
          placeholder={noteOpen(notes, languages) ? t('routes.noteOpen') : placeholder}
          aria-label={tab === language ? label : label + ' (' + f.language(tab) + ')'}
        />
      </label>
      {original && (
        <p className="translation-original">
          <span>{t('books.tr.original')}</span> <bdi lang={language}>{original}</bdi>
        </p>
      )}
    </div>
  );
}
