/** Automatic merging of duplicate books, as admins see it in the merge panel. */
const de = {
  'source.dedupeTitle': 'Mögliche Dubletten',
  'source.dedupeScan': 'Jetzt prüfen',
  'source.dedupeHint':
    'Alle sechs Stunden werden Bücher mit gleichem Titel, gleichem Untertitel und denselben Autorinnen und Autoren automatisch zusammengeführt, wenn nichts dagegen spricht. Hier steht, was dafür noch geprüft werden muss.',
  'source.dedupeNone': 'Gerade gibt es keine möglichen Dubletten.',
  'source.dedupeNext': 'Wird beim nächsten Lauf automatisch zusammengeführt.',
  'source.dedupeMerged': '{count} Dublette zusammengeführt|{count} Dubletten zusammengeführt',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'source.dedupeTitle': 'Possible duplicates',
  'source.dedupeScan': 'Check now',
  'source.dedupeHint':
    'Every six hours, books with the same title, subtitle and authors are merged automatically when nothing speaks against it. Listed here is what still needs a look.',
  'source.dedupeNone': 'There are no possible duplicates right now.',
  'source.dedupeNext': 'Will be merged automatically at the next run.',
  'source.dedupeMerged': '{count} duplicate merged|{count} duplicates merged',
};
const fr: Messages = {
  'source.dedupeTitle': 'Doublons possibles',
  'source.dedupeScan': 'Vérifier maintenant',
  'source.dedupeHint':
    'Toutes les six heures, les livres avec le même titre, le même sous-titre et les mêmes auteurs sont fusionnés automatiquement si rien ne s’y oppose. Ici figure ce qui reste à vérifier.',
  'source.dedupeNone': 'Aucun doublon possible pour l’instant.',
  'source.dedupeNext': 'Sera fusionné automatiquement au prochain passage.',
  'source.dedupeMerged': '{count} doublon fusionné|{count} doublons fusionnés',
};
const es: Messages = {
  'source.dedupeTitle': 'Posibles duplicados',
  'source.dedupeScan': 'Comprobar ahora',
  'source.dedupeHint':
    'Cada seis horas, los libros con el mismo título, subtítulo y autores se fusionan automáticamente si nada lo impide. Aquí aparece lo que aún hay que revisar.',
  'source.dedupeNone': 'Ahora mismo no hay posibles duplicados.',
  'source.dedupeNext': 'Se fusionará automáticamente en la próxima pasada.',
  'source.dedupeMerged': '{count} duplicado fusionado|{count} duplicados fusionados',
};
const it: Messages = {
  'source.dedupeTitle': 'Possibili duplicati',
  'source.dedupeScan': 'Controlla ora',
  'source.dedupeHint':
    'Ogni sei ore, i libri con lo stesso titolo, sottotitolo e autori vengono uniti automaticamente se nulla lo impedisce. Qui c’è ciò che resta da controllare.',
  'source.dedupeNone': 'Al momento non ci sono possibili duplicati.',
  'source.dedupeNext': 'Verrà unito automaticamente al prossimo passaggio.',
  'source.dedupeMerged': '{count} duplicato unito|{count} duplicati uniti',
};
export const bookDedupeMessages = { de, en, fr, es, it };
