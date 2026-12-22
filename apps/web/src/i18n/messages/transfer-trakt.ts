/** Trakt import/export and Taleshelf archive restore, in all five locales. */
const de = {
  'transfer.episodeSummary': '{episodes} Folgen im Verlauf · {ratings} Staffel-/Folgenwertungen',
  'transfer.taleshelfArchive': 'Taleshelf-Archiv',
  'transfer.fileHintTrakt':
    'Lade den Trakt-Datenexport als ZIP hoch, ohne ihn zu entpacken, oder einzelne JSON-Dateien daraus. Übernommen werden Verlauf mit Episoden, Bewertungen (auch von Staffeln und Folgen), Watchlist, Favoriten, abgebrochene Serien und eigene Listen.',
  'transfer.fileHintTaleshelf':
    'Lade dein Taleshelf-Archiv (ZIP oder taleshelf.json) hoch. Wiederhergestellt werden Filme und Serien mit exakten Sichtungszeiten, Episodenverlauf, Episoden- und Staffelwertungen, Rezensionen als private Entwürfe und Listen; Einstellungen, Bücher, Social-Verbindungen und Planung wählst du in der Vorschau.',
  'transfer.format.trakt': 'Trakt (JSON)',
  'transfer.hint.trakt':
    'Verlauf, gesehene Titel und Folgen, Bewertungen (1–10), Watchlist, Favoriten und Listen als JSON im Format der Trakt-API. Taleshelf liest die Dateien mit dem Trakt-Import wieder ein.',
  'transfer.formatsMore':
    'Trakt: Verlauf mit exakten Zeiten, Episoden (nach TMDB-Staffel/-Folge zugeordnet), Bewertungen von Filmen, Serien, Staffeln und Folgen, Watchlist, Favoriten, abgebrochene Serien, eigene Listen und Rezensions-Kommentare. Sammlung und Wiedergabestand werden nicht übernommen. Taleshelf-Archiv: Film- und Serienbibliothek samt Episodenverlauf, dazu wählbar Einstellungen, Bücher, Social-Verbindungen und Planung; Freundschaften, Community-Inhalte, Theorie-Zeitkapseln und Watch-Abende bleiben im Archiv.',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'transfer.episodeSummary':
    '{episodes} episodes in the history · {ratings} season/episode ratings',
  'transfer.taleshelfArchive': 'Taleshelf archive',
  'transfer.fileHintTrakt':
    'Upload the Trakt data export as a ZIP without extracting it, or individual JSON files from it. History with episodes, ratings (including seasons and episodes), watchlist, favourites, dropped shows and your own lists are imported.',
  'transfer.fileHintTaleshelf':
    'Upload your Taleshelf archive (ZIP or taleshelf.json). Films and TV shows are restored with exact viewing times, episode history, episode and season ratings, reviews as private drafts, and lists; settings, books, social connections and planning are chosen in the preview.',
  'transfer.format.trakt': 'Trakt (JSON)',
  'transfer.hint.trakt':
    'History, watched titles and episodes, ratings (1–10), watchlist, favourites and lists as JSON in the Trakt API format. Taleshelf reads the files back with the Trakt import.',
  'transfer.formatsMore':
    'Trakt: history with exact times, episodes (matched by TMDB season/episode), ratings of films, shows, seasons and episodes, watchlist, favourites, dropped shows, your own lists and review comments. Collection and playback progress are not imported. Taleshelf archive: film and TV library including episode history, plus optional settings, books, social connections and planning; friendships, community content, theory capsules and watch parties stay in the archive.',
};
const fr: Messages = {
  'transfer.episodeSummary':
    '{episodes} épisodes dans l’historique · {ratings} notes de saisons/épisodes',
  'transfer.taleshelfArchive': 'Archive Taleshelf',
  'transfer.fileHintTrakt':
    'Importez l’export de données Trakt en ZIP sans le décompresser, ou des fichiers JSON qu’il contient. Historique avec épisodes, notes (saisons et épisodes compris), liste à voir, favoris, séries abandonnées et listes personnelles sont repris.',
  'transfer.fileHintTaleshelf':
    'Importez votre archive Taleshelf (ZIP ou taleshelf.json). Films et séries sont restaurés avec les heures exactes de visionnage, l’historique des épisodes, les notes d’épisodes et de saisons, les critiques en brouillons privés et les listes ; réglages, livres, liens sociaux et planification se choisissent dans l’aperçu.',
  'transfer.format.trakt': 'Trakt (JSON)',
  'transfer.hint.trakt':
    'Historique, titres et épisodes vus, notes (1–10), liste à voir, favoris et listes en JSON au format de l’API Trakt. Taleshelf relit ces fichiers avec l’import Trakt.',
  'transfer.formatsMore':
    'Trakt : historique avec heures exactes, épisodes (associés par saison/épisode TMDB), notes de films, séries, saisons et épisodes, liste à voir, favoris, séries abandonnées, listes personnelles et commentaires-critiques. Collection et progression de lecture ne sont pas reprises. Archive Taleshelf : bibliothèque de films et séries avec l’historique des épisodes, plus au choix réglages, livres, liens sociaux et planification ; amitiés, contenus de communautés, capsules de théories et soirées visionnage restent dans l’archive.',
};
const es: Messages = {
  'transfer.episodeSummary':
    '{episodes} episodios en el historial · {ratings} puntuaciones de temporadas/episodios',
  'transfer.taleshelfArchive': 'Archivo de Taleshelf',
  'transfer.fileHintTrakt':
    'Sube la exportación de datos de Trakt como ZIP sin descomprimirla, o archivos JSON sueltos. Se importan historial con episodios, puntuaciones (también de temporadas y episodios), pendientes, favoritos, series abandonadas y listas propias.',
  'transfer.fileHintTaleshelf':
    'Sube tu archivo de Taleshelf (ZIP o taleshelf.json). Se restauran películas y series con horas exactas de visionado, historial de episodios, puntuaciones de episodios y temporadas, reseñas como borradores privados y listas; ajustes, libros, conexiones sociales y planificación se eligen en la vista previa.',
  'transfer.format.trakt': 'Trakt (JSON)',
  'transfer.hint.trakt':
    'Historial, títulos y episodios vistos, puntuaciones (1–10), pendientes, favoritos y listas en JSON con el formato de la API de Trakt. Taleshelf vuelve a leer los archivos con la importación de Trakt.',
  'transfer.formatsMore':
    'Trakt: historial con horas exactas, episodios (asignados por temporada/episodio de TMDB), puntuaciones de películas, series, temporadas y episodios, pendientes, favoritos, series abandonadas, listas propias y comentarios de reseña. La colección y el progreso de reproducción no se importan. Archivo de Taleshelf: biblioteca de películas y series con el historial de episodios y, a elegir, ajustes, libros, conexiones sociales y planificación; amistades, contenido de comunidades, cápsulas de teorías y sesiones de visionado quedan en el archivo.',
};
const it: Messages = {
  'transfer.episodeSummary':
    '{episodes} episodi nella cronologia · {ratings} voti di stagioni/episodi',
  'transfer.taleshelfArchive': 'Archivio Taleshelf',
  'transfer.fileHintTrakt':
    'Carica l’esportazione dati di Trakt come ZIP senza estrarla, oppure singoli file JSON. Vengono importati cronologia con episodi, voti (anche di stagioni ed episodi), lista da vedere, preferiti, serie abbandonate e liste personali.',
  'transfer.fileHintTaleshelf':
    'Carica il tuo archivio Taleshelf (ZIP o taleshelf.json). Film e serie vengono ripristinati con orari di visione esatti, cronologia degli episodi, voti di episodi e stagioni, recensioni come bozze private e liste; impostazioni, libri, connessioni social e pianificazione si scelgono nell’anteprima.',
  'transfer.format.trakt': 'Trakt (JSON)',
  'transfer.hint.trakt':
    'Cronologia, titoli ed episodi visti, voti (1–10), lista da vedere, preferiti e liste in JSON nel formato dell’API di Trakt. Taleshelf rilegge i file con l’importazione Trakt.',
  'transfer.formatsMore':
    'Trakt: cronologia con orari esatti, episodi (abbinati per stagione/episodio TMDB), voti di film, serie, stagioni ed episodi, lista da vedere, preferiti, serie abbandonate, liste personali e commenti-recensione. Collezione e avanzamento di riproduzione non vengono importati. Archivio Taleshelf: libreria di film e serie con la cronologia degli episodi e, a scelta, impostazioni, libri, connessioni social e pianificazione; amicizie, contenuti delle community, capsule di teorie e serate di visione restano nell’archivio.',
};
export const transferTraktMessages = { de, en, fr, es, it };
