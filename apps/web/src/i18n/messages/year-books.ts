const de = {
  'yb.title': 'Gelesen',
  'yb.more': '{count} mehr als im Vorjahr',
  'yb.fewer': '{count} weniger als im Vorjahr',
  'yb.finished': 'Bücher beendet',
  'yb.pages': 'Seiten',
  'yb.mean': 'Ø Wertung',
  'yb.months': 'Beendete Bücher pro Monat',
  'yb.books': '{count} Buch|{count} Bücher',
  'yb.top': 'Deine Lieblingsbücher des Jahres',
  'yb.pageCount': '{count} Seite|{count} Seiten',
  'yb.longest': 'Längstes Buch: {title}',
  'yb.authors': 'Am meisten gelesen:',
  'yb.note':
    'Zählt Bücher mit Status „Gelesen“ und Enddatum in diesem Jahr. Wiederholtes Lesen hat kein eigenes Datum und zählt nicht erneut.',
} as const;
type Messages = Record<keyof typeof de, string>;

const en: Messages = {
  'yb.title': 'Read',
  'yb.more': '{count} more than last year',
  'yb.fewer': '{count} fewer than last year',
  'yb.finished': 'Books finished',
  'yb.pages': 'Pages',
  'yb.mean': 'Avg. rating',
  'yb.months': 'Books finished per month',
  'yb.books': '{count} book|{count} books',
  'yb.top': 'Your favourite books of the year',
  'yb.pageCount': '{count} page|{count} pages',
  'yb.longest': 'Longest book: {title}',
  'yb.authors': 'Most read:',
  'yb.note':
    'Counts books marked as read with a finish date in this year. Rereads have no date of their own and are not counted again.',
};

const fr: Messages = {
  'yb.title': 'Lu',
  'yb.more': '{count} de plus que l’an dernier',
  'yb.fewer': '{count} de moins que l’an dernier',
  'yb.finished': 'Livres terminés',
  'yb.pages': 'Pages',
  'yb.mean': 'Note moyenne',
  'yb.months': 'Livres terminés par mois',
  'yb.books': '{count} livre|{count} livres',
  'yb.top': 'Tes livres préférés de l’année',
  'yb.pageCount': '{count} page|{count} pages',
  'yb.longest': 'Livre le plus long : {title}',
  'yb.authors': 'Les plus lus :',
  'yb.note':
    'Compte les livres marqués comme lus avec une date de fin dans l’année. Les relectures n’ont pas de date propre et ne comptent pas à nouveau.',
};

const es: Messages = {
  'yb.title': 'Leído',
  'yb.more': '{count} más que el año anterior',
  'yb.fewer': '{count} menos que el año anterior',
  'yb.finished': 'Libros terminados',
  'yb.pages': 'Páginas',
  'yb.mean': 'Nota media',
  'yb.months': 'Libros terminados por mes',
  'yb.books': '{count} libro|{count} libros',
  'yb.top': 'Tus libros favoritos del año',
  'yb.pageCount': '{count} página|{count} páginas',
  'yb.longest': 'Libro más largo: {title}',
  'yb.authors': 'Más leídos:',
  'yb.note':
    'Cuenta los libros marcados como leídos con fecha de fin en este año. Las relecturas no tienen fecha propia y no vuelven a contar.',
};

const it: Messages = {
  'yb.title': 'Letto',
  'yb.more': '{count} in più rispetto all’anno scorso',
  'yb.fewer': '{count} in meno rispetto all’anno scorso',
  'yb.finished': 'Libri finiti',
  'yb.pages': 'Pagine',
  'yb.mean': 'Voto medio',
  'yb.months': 'Libri finiti al mese',
  'yb.books': '{count} libro|{count} libri',
  'yb.top': 'I tuoi libri preferiti dell’anno',
  'yb.pageCount': '{count} pagina|{count} pagine',
  'yb.longest': 'Libro più lungo: {title}',
  'yb.authors': 'Più letti:',
  'yb.note':
    'Conta i libri segnati come letti con data di fine in quest’anno. Le riletture non hanno una data propria e non vengono contate di nuovo.',
};

export const yearBookMessages = { de, en, fr, es, it };
