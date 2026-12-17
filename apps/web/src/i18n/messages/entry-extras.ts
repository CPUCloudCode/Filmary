/** Who sees own criteria and notes: per entry, account default and display for others. */
const de = {
  'extras.criteriaAudience': 'Wer sieht deine Kriterien?',
  'extras.notesAudience': 'Wer sieht deine Notiz?',
  'extras.default': 'Standard: {audience}',
  'extras.defaultHint': 'Folgt deiner Einstellung unter Datenschutz.',
  'extras.onlyYou': 'Nur du',
  'extras.capped':
    'Der Eintrag selbst ist „{audience}“: weiter reichen Kriterien und Notiz auch nicht.',
  'extras.settingsTitle': 'Kriterien und Notizen',
  'extras.settingsHint':
    'Standard für Einträge ohne eigene Wahl. Im Editor stellst du einzelne Einträge um. Sichtbar wird nie mehr als der Eintrag selbst.',
  'extras.criteria': 'Bewertungskriterien',
  'extras.notes': 'Notizen',
  'extras.show': 'Geteilte Notiz und Kriterien zu „{title}“',
  'extras.showBy': 'Geteilte Notiz und Kriterien von {name}',
  'extras.note': 'Notiz',
  'extras.criteriaTitle': 'Kriterien',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'extras.criteriaAudience': 'Who sees your criteria?',
  'extras.notesAudience': 'Who sees your note?',
  'extras.default': 'Default: {audience}',
  'extras.defaultHint': 'Follows your privacy setting.',
  'extras.onlyYou': 'Only you',
  'extras.capped': 'The entry itself is “{audience}”, so criteria and note reach no further.',
  'extras.settingsTitle': 'Criteria and notes',
  'extras.settingsHint':
    'Default for entries without their own choice. Change single entries in the editor. Nothing ever shows further than the entry itself.',
  'extras.criteria': 'Rating criteria',
  'extras.notes': 'Notes',
  'extras.show': 'Shared note and criteria on “{title}”',
  'extras.showBy': 'Shared note and criteria by {name}',
  'extras.note': 'Note',
  'extras.criteriaTitle': 'Criteria',
};
const fr: Messages = {
  'extras.criteriaAudience': 'Qui voit tes critères ?',
  'extras.notesAudience': 'Qui voit ta note ?',
  'extras.default': 'Par défaut : {audience}',
  'extras.defaultHint': 'Suit ton réglage de confidentialité.',
  'extras.onlyYou': 'Toi seul·e',
  'extras.capped':
    'L’entrée elle-même est « {audience} » : critères et note ne vont pas plus loin.',
  'extras.settingsTitle': 'Critères et notes',
  'extras.settingsHint':
    'Par défaut pour les entrées sans choix propre. Tu modifies chaque entrée dans l’éditeur. Rien n’est jamais plus visible que l’entrée elle-même.',
  'extras.criteria': 'Critères de notation',
  'extras.notes': 'Notes',
  'extras.show': 'Note et critères partagés sur « {title} »',
  'extras.showBy': 'Note et critères partagés par {name}',
  'extras.note': 'Note',
  'extras.criteriaTitle': 'Critères',
};
const es: Messages = {
  'extras.criteriaAudience': '¿Quién ve tus criterios?',
  'extras.notesAudience': '¿Quién ve tu nota?',
  'extras.default': 'Predeterminado: {audience}',
  'extras.defaultHint': 'Sigue tu ajuste de privacidad.',
  'extras.onlyYou': 'Solo tú',
  'extras.capped': 'La entrada en sí es «{audience}»: criterios y nota no llegan más lejos.',
  'extras.settingsTitle': 'Criterios y notas',
  'extras.settingsHint':
    'Predeterminado para entradas sin elección propia. Cambia entradas sueltas en el editor. Nunca se ve más que la propia entrada.',
  'extras.criteria': 'Criterios de valoración',
  'extras.notes': 'Notas',
  'extras.show': 'Nota y criterios compartidos sobre «{title}»',
  'extras.showBy': 'Nota y criterios compartidos por {name}',
  'extras.note': 'Nota',
  'extras.criteriaTitle': 'Criterios',
};
const it: Messages = {
  'extras.criteriaAudience': 'Chi vede i tuoi criteri?',
  'extras.notesAudience': 'Chi vede la tua nota?',
  'extras.default': 'Predefinito: {audience}',
  'extras.defaultHint': 'Segue la tua impostazione della privacy.',
  'extras.onlyYou': 'Solo tu',
  'extras.capped': 'La voce stessa è «{audience}»: criteri e nota non arrivano oltre.',
  'extras.settingsTitle': 'Criteri e note',
  'extras.settingsHint':
    'Predefinito per le voci senza una scelta propria. Cambi le singole voci nell’editor. Non si vede mai più della voce stessa.',
  'extras.criteria': 'Criteri di valutazione',
  'extras.notes': 'Note',
  'extras.show': 'Nota e criteri condivisi su «{title}»',
  'extras.showBy': 'Nota e criteri condivisi da {name}',
  'extras.note': 'Nota',
  'extras.criteriaTitle': 'Criteri',
};
export const entryExtrasMessages = { de, en, fr, es, it };
