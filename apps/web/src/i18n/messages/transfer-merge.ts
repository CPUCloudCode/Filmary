const de = {
  'transfer.mergePolicy': 'Wenn ein Titel schon in deiner Bibliothek ist',
  'transfer.merge.KEEP': 'Vorhandene Werte behalten',
  'transfer.merge.OVERWRITE': 'Importierte Werte übernehmen',
  'transfer.mergeKeepHint':
    'Deine bisherigen Status und Favoriten bleiben erhalten. Vorhandene Bewertungen und Notizen haben Vorrang; fehlende werden ergänzt.',
  'transfer.mergeOverwriteHint':
    'Vorhandene Status, Bewertungen, Favoriten und Notizen werden durch die Angaben aus der Datei ersetzt. Fehlende oder leere Angaben löschen keine Werte. Ohne Favoritenangabe bleibt dein bisheriger Favorit erhalten.',
  'transfer.mergeSafety':
    'Es bleibt ein Bibliothekseintrag pro Titel. Sichtungen und Listen werden ohne Duplikate ergänzt. Bestehende Freigaben und Rezensionen bleiben erhalten.',
  'transfer.mergeSummary': 'Bei vorhandenen Titeln: {policy}.',
  'transfer.existingEntry':
    'Schon in deiner Bibliothek · Bisherige Bewertung: {existing} · Bewertung im Import: {incoming}',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'transfer.mergePolicy': 'When a title is already in your library',
  'transfer.merge.KEEP': 'Keep existing values',
  'transfer.merge.OVERWRITE': 'Use imported values',
  'transfer.mergeKeepHint':
    'Your existing statuses and favorites are preserved. Existing ratings and notes take priority; missing ones are filled.',
  'transfer.mergeOverwriteHint':
    'Existing statuses, ratings, favorites and notes are replaced with values from the file. Missing or blank values never erase data. Without a favorite value, your existing favorite is preserved.',
  'transfer.mergeSafety':
    'Each title keeps one library entry. Views and lists are added without duplicates. Existing visibility and reviews are preserved.',
  'transfer.mergeSummary': 'For existing titles: {policy}.',
  'transfer.existingEntry':
    'Already in your library · Existing rating: {existing} · Imported rating: {incoming}',
};
const fr: Messages = {
  'transfer.mergePolicy': 'Si le titre est déjà dans votre bibliothèque',
  'transfer.merge.KEEP': 'Conserver les valeurs existantes',
  'transfer.merge.OVERWRITE': 'Utiliser les valeurs importées',
  'transfer.mergeKeepHint':
    'Vos statuts et favoris sont conservés. Les notes et commentaires existants sont prioritaires ; les champs manquants sont complétés.',
  'transfer.mergeOverwriteHint':
    'Les statuts, notes, favoris et commentaires sont remplacés par les valeurs du fichier. Les champs absents ou vides ne suppriment rien. Sans indication de favori, votre choix est conservé.',
  'transfer.mergeSafety':
    'Une seule entrée par titre. Visionnages et listes sont complétés sans doublons. Visibilité et critiques existantes sont conservées.',
  'transfer.mergeSummary': 'Pour les titres existants : {policy}.',
  'transfer.existingEntry':
    'Déjà dans votre bibliothèque · Note actuelle : {existing} · Note importée : {incoming}',
};
const es: Messages = {
  'transfer.mergePolicy': 'Si el título ya está en tu biblioteca',
  'transfer.merge.KEEP': 'Conservar los valores existentes',
  'transfer.merge.OVERWRITE': 'Usar los valores importados',
  'transfer.mergeKeepHint':
    'Se conservan tus estados y favoritos. Tus puntuaciones y notas actuales tienen prioridad; se rellenan las que faltan.',
  'transfer.mergeOverwriteHint':
    'Los estados, puntuaciones, favoritos y notas se sustituyen por los valores del archivo. Los campos ausentes o vacíos no borran datos. Sin un valor de favorito, se conserva tu elección.',
  'transfer.mergeSafety':
    'Cada título conserva una sola entrada. Se añaden visionados y listas sin duplicados. Se conservan la visibilidad y las reseñas existentes.',
  'transfer.mergeSummary': 'Para títulos existentes: {policy}.',
  'transfer.existingEntry':
    'Ya en tu biblioteca · Puntuación actual: {existing} · Puntuación importada: {incoming}',
};
const it: Messages = {
  'transfer.mergePolicy': 'Se il titolo è già nella tua libreria',
  'transfer.merge.KEEP': 'Mantieni i valori esistenti',
  'transfer.merge.OVERWRITE': 'Usa i valori importati',
  'transfer.mergeKeepHint':
    'Stati e preferiti esistenti vengono mantenuti. Voti e note esistenti hanno la precedenza; quelli mancanti vengono aggiunti.',
  'transfer.mergeOverwriteHint':
    'Stati, voti, preferiti e note vengono sostituiti con i valori del file. I campi mancanti o vuoti non cancellano dati. Senza indicazione del preferito, la tua scelta viene mantenuta.',
  'transfer.mergeSafety':
    'Ogni titolo conserva una sola voce. Visioni e liste vengono aggiunte senza duplicati. Visibilità e recensioni esistenti vengono mantenute.',
  'transfer.mergeSummary': 'Per i titoli esistenti: {policy}.',
  'transfer.existingEntry':
    'Già nella tua libreria · Voto attuale: {existing} · Voto importato: {incoming}',
};
export const transferMergeMessages = { de, en, fr, es, it };
