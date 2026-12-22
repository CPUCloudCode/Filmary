const de = {
  'transfer.sourceFormat.goodreads': 'Bücher · CSV',
  'transfer.goodreads.dropHint': 'CSV · maximal 10 MB',
  'transfer.goodreads.invalidFile': 'Bitte eine Goodreads-CSV-Datei auswählen.',
  'transfer.guide.goodreads.1':
    'Melde dich bei Goodreads an und öffne {link} (My Books → Import/Export).',
  'transfer.guide.goodreads.2':
    'Klicke auf „Export Library“. Sobald dein Export bereit ist, lade die CSV über den angezeigten Export-Link herunter.',
  'transfer.guide.goodreads.3':
    'Lade goodreads_library_export.csv hier unverändert hoch und überprüfe die Buchzuordnungen.',
  'transfer.fileHintGoodreads':
    'Bücher mit Lesestatus, Sternbewertungen, Seitenzahl, Lesedatum, Hinzufügedatum, Wiederholungen und eigenen Regalen als Buchlisten. ISBNs werden zuerst gesucht, sonst Titel und Autor. Rezensionen werden private Entwürfe, private Notizen bleiben privat. Besitzangaben, Regale-Reihenfolge und fremde Bewertungen werden nicht übernommen. Bis zu 5.000 Bücher.',
  'transfer.goodreads.keep':
    'Vorhandene Lesestatus, Bewertungen und Notizen haben Vorrang. Fehlende Angaben werden ergänzt.',
  'transfer.goodreads.overwrite':
    'Der Lesestatus sowie vorhandene Angaben zu Bewertung, Lesedatum, Ausgabe, Seitenzahl, Wiederholungen und Notizen aus der Datei haben Vorrang. Leere Bewertungen und Notizen löschen keine Werte.',
  'transfer.goodreads.safety':
    'Je Werk gibt es einen Bibliothekseintrag. Eigene Regale werden als Buchlisten ergänzt; bestehende Freigaben, Favoriten und Rezensionen bleiben erhalten.',
  'transfer.goodreads.undo':
    'Importierte Einträge, Entwürfe und Listen-Ergänzungen werden zurückgenommen, soweit sie seit dem Import unverändert sind.',
  'transfer.goodreads.book': 'Buch',
  'transfer.goodreads.results': 'Ergebnis je Buch',
  'transfer.goodreads.candidate': 'Buchvorschläge',
  'transfer.goodreads.manual': 'Oder ISBN bzw. Taleshelf-Buch-ID eingeben',
  'transfer.goodreads.readDate': 'Gelesen am {date}',
  'transfer.goodreads.pages': '{count} Seiten',
  'transfer.goodreads.review': 'Rezensionsentwurf',
  'transfer.goodreads.notes': 'Private Notizen',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'transfer.sourceFormat.goodreads': 'Books · CSV',
  'transfer.goodreads.dropHint': 'CSV · up to 10 MB',
  'transfer.goodreads.invalidFile': 'Please choose a Goodreads CSV file.',
  'transfer.guide.goodreads.1': 'Sign in to Goodreads and open {link} (My Books → Import/Export).',
  'transfer.guide.goodreads.2':
    'Click “Export Library”. When your export is ready, download the CSV using the displayed export link.',
  'transfer.guide.goodreads.3':
    'Upload goodreads_library_export.csv here unchanged and review your book matches.',
  'transfer.fileHintGoodreads':
    'Books with reading status, star ratings, page count, dates read and added, rereads and custom shelves as book lists. ISBNs are searched first, then title and author. Reviews become private drafts and private notes stay private. Ownership, shelf order and other readers’ ratings are not imported. Up to 5,000 books.',
  'transfer.goodreads.keep':
    'Existing reading statuses, ratings and notes take priority. Missing details are filled in.',
  'transfer.goodreads.overwrite':
    'Reading status and supplied ratings, dates read, edition, page count, rereads and notes take priority. Blank ratings and notes do not erase existing values.',
  'transfer.goodreads.safety':
    'There is one library entry per work. Custom shelves are added as book lists; existing visibility, favorites and reviews are preserved.',
  'transfer.goodreads.undo':
    'Imported entries, drafts and list additions are reversed as long as they have remained unchanged since the import.',
  'transfer.goodreads.book': 'Book',
  'transfer.goodreads.results': 'Result for each book',
  'transfer.goodreads.candidate': 'Book suggestions',
  'transfer.goodreads.manual': 'Or enter an ISBN or Taleshelf book ID',
  'transfer.goodreads.readDate': 'Read on {date}',
  'transfer.goodreads.pages': '{count} pages',
  'transfer.goodreads.review': 'Review draft',
  'transfer.goodreads.notes': 'Private notes',
};
const fr: Messages = {
  'transfer.sourceFormat.goodreads': 'Livres · CSV',
  'transfer.goodreads.dropHint': 'CSV · 10 Mo maximum',
  'transfer.goodreads.invalidFile': 'Choisis un fichier CSV Goodreads.',
  'transfer.guide.goodreads.1':
    'Connecte-toi à Goodreads et ouvre {link} (My Books → Import/Export).',
  'transfer.guide.goodreads.2':
    'Clique sur « Export Library ». Quand ton export est prêt, télécharge le CSV via le lien affiché.',
  'transfer.guide.goodreads.3':
    'Importe ici goodreads_library_export.csv sans le modifier et vérifie les correspondances.',
  'transfer.fileHintGoodreads':
    'Livres avec statut, notes, nombre de pages, dates de lecture et d’ajout, relectures et étagères personnalisées sous forme de listes. Recherche par ISBN puis titre et auteur. Les critiques deviennent des brouillons privés, les notes privées le restent. La possession, l’ordre des étagères et les notes des autres lecteurs sont exclus. Jusqu’à 5 000 livres.',
  'transfer.goodreads.keep':
    'Les statuts, notes et remarques existants sont prioritaires. Les données manquantes sont complétées.',
  'transfer.goodreads.overwrite':
    'Le statut et les notes, dates de lecture, éditions, pages, relectures et remarques fournis sont prioritaires. Les valeurs vides de note ou remarque ne suppriment rien.',
  'transfer.goodreads.safety':
    'Une entrée par œuvre. Les étagères personnalisées deviennent des listes ; les visibilités, favoris et critiques existants sont conservés.',
  'transfer.goodreads.undo':
    'Les entrées, brouillons et ajouts aux listes importés sont annulés s’ils sont restés inchangés.',
  'transfer.goodreads.book': 'Livre',
  'transfer.goodreads.results': 'Résultat par livre',
  'transfer.goodreads.candidate': 'Livres proposés',
  'transfer.goodreads.manual': 'Ou saisis un ISBN ou un ID de livre Taleshelf',
  'transfer.goodreads.readDate': 'Lu le {date}',
  'transfer.goodreads.pages': '{count} pages',
  'transfer.goodreads.review': 'Brouillon de critique',
  'transfer.goodreads.notes': 'Notes privées',
};
const es: Messages = {
  'transfer.sourceFormat.goodreads': 'Libros · CSV',
  'transfer.goodreads.dropHint': 'CSV · hasta 10 MB',
  'transfer.goodreads.invalidFile': 'Selecciona un archivo CSV de Goodreads.',
  'transfer.guide.goodreads.1':
    'Inicia sesión en Goodreads y abre {link} (My Books → Import/Export).',
  'transfer.guide.goodreads.2':
    'Pulsa «Export Library». Cuando esté listo, descarga el CSV desde el enlace que aparece.',
  'transfer.guide.goodreads.3':
    'Sube aquí goodreads_library_export.csv sin modificarlo y revisa las coincidencias.',
  'transfer.fileHintGoodreads':
    'Libros con estado de lectura, valoraciones, páginas, fechas de lectura y alta, relecturas y estantes propios como listas. Se busca por ISBN y después por título y autor. Las reseñas pasan a borradores privados y las notas siguen siendo privadas. Se excluyen propiedad, orden de estantes y valoraciones ajenas. Hasta 5000 libros.',
  'transfer.goodreads.keep':
    'Tienen prioridad los estados, valoraciones y notas existentes. Se completan los datos que faltan.',
  'transfer.goodreads.overwrite':
    'Tienen prioridad el estado y los datos de valoración, fecha de lectura, edición, páginas, relecturas y notas del archivo. Los valores vacíos de valoración y notas no borran datos.',
  'transfer.goodreads.safety':
    'Una entrada por obra. Los estantes propios se añaden como listas; se conservan la visibilidad, los favoritos y las reseñas existentes.',
  'transfer.goodreads.undo':
    'Se revierten las entradas, borradores y añadidos a listas importados que no hayan cambiado.',
  'transfer.goodreads.book': 'Libro',
  'transfer.goodreads.results': 'Resultado por libro',
  'transfer.goodreads.candidate': 'Libros sugeridos',
  'transfer.goodreads.manual': 'O introduce un ISBN o ID de libro de Taleshelf',
  'transfer.goodreads.readDate': 'Leído el {date}',
  'transfer.goodreads.pages': '{count} páginas',
  'transfer.goodreads.review': 'Borrador de reseña',
  'transfer.goodreads.notes': 'Notas privadas',
};
const it: Messages = {
  'transfer.sourceFormat.goodreads': 'Libri · CSV',
  'transfer.goodreads.dropHint': 'CSV · massimo 10 MB',
  'transfer.goodreads.invalidFile': 'Seleziona un file CSV di Goodreads.',
  'transfer.guide.goodreads.1': 'Accedi a Goodreads e apri {link} (My Books → Import/Export).',
  'transfer.guide.goodreads.2':
    'Clicca su «Export Library». Quando l’esportazione è pronta, scarica il CSV dal link mostrato.',
  'transfer.guide.goodreads.3':
    'Carica qui goodreads_library_export.csv senza modificarlo e controlla gli abbinamenti.',
  'transfer.fileHintGoodreads':
    'Libri con stato, voti, pagine, date di lettura e aggiunta, riletture e scaffali personalizzati come liste. Si cerca prima per ISBN, poi per titolo e autore. Le recensioni diventano bozze private e le note restano private. Possesso, ordine degli scaffali e voti altrui sono esclusi. Fino a 5000 libri.',
  'transfer.goodreads.keep':
    'Lo stato, i voti e le note esistenti hanno la precedenza. I dati mancanti vengono completati.',
  'transfer.goodreads.overwrite':
    'Hanno la precedenza lo stato e i dati forniti di voto, data di lettura, edizione, pagine, riletture e note. Voti e note vuoti non cancellano i dati.',
  'transfer.goodreads.safety':
    'Una voce per opera. Gli scaffali personalizzati diventano liste; visibilità, preferiti e recensioni esistenti vengono conservati.',
  'transfer.goodreads.undo':
    'Le voci, bozze e aggiunte alle liste importate vengono annullate se sono rimaste invariate.',
  'transfer.goodreads.book': 'Libro',
  'transfer.goodreads.results': 'Risultato per libro',
  'transfer.goodreads.candidate': 'Libri suggeriti',
  'transfer.goodreads.manual': 'Oppure inserisci un ISBN o un ID libro Taleshelf',
  'transfer.goodreads.readDate': 'Letto il {date}',
  'transfer.goodreads.pages': '{count} pagine',
  'transfer.goodreads.review': 'Bozza di recensione',
  'transfer.goodreads.notes': 'Note private',
};
export const transferGoodreadsMessages = { de, en, fr, es, it };
