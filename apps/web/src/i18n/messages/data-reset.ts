const de = {
  'danger.title': 'Gefahrenzone',
  'danger.intro':
    'Diese Aktionen betreffen nur deine eigenen Daten und lassen sich nicht rückgängig machen. Exportiere vorher bei Bedarf deine Daten.',
  'danger.scoresTitle': 'Bewertungen zurücksetzen',
  'danger.scoresText':
    'Entfernt alle Titelbewertungen eines Typs samt Bewertungsverlauf, bei Serien auch die Staffelbewertungen. Status, Sichtungen und Rezensionstexte bleiben.',
  'danger.scoresMovies': 'Filmbewertungen zurücksetzen',
  'danger.scoresShows': 'Serienbewertungen zurücksetzen',
  'danger.favoritesTitle': 'Favoriten entfernen',
  'danger.favoritesText':
    'Entfernt alle Lieblingsfilme und -serien sowie Lieblingspersonen, -firmen und -sender. Status und Bewertungen bleiben.',
  'danger.favoritesButton': 'Alle Favoriten entfernen',
  'danger.reviewsTitle': 'Rezensionen löschen',
  'danger.reviewsText':
    'Löscht alle deine Rezensionen samt Likes und Kommentaren darunter. Deine Bewertungen bleiben in der Bibliothek.',
  'danger.reviewsButton': 'Alle Rezensionen löschen',
  'danger.messagesTitle': 'Community-Nachrichten löschen',
  'danger.messagesText':
    'Löscht alle deine Community-Beiträge und Kommentare, auch unter Rezensionen. Statt deines Texts steht dort „[Nachricht wurde gelöscht]“, damit Antworten anderer erhalten bleiben; Beiträge ohne Antworten verschwinden komplett.',
  'danger.messagesButton': 'Alle Nachrichten löschen',
  'danger.listTitle': 'Liste löschen',
  'danger.listText':
    'Achtung: Löscht dauerhaft alle Film- oder Serieneinträge mit Sichtungen, Tagebuch, Fortschritt, Aktivität und den Rezensionen dieser Titel. Eigene Listen behalten öffentliche Titel.',
  'danger.listMovies': 'Filmliste löschen',
  'danger.listShows': 'Serienliste löschen',
  'danger.affected': 'Betrifft {count} Datensatz|Betrifft {count} Datensätze',
  'danger.confirmText': 'Das lässt sich nicht rückgängig machen.',
  'danger.typeHint': 'Gib zur Bestätigung {word} ein.',
  'danger.word': 'LÖSCHEN',
  'danger.done': 'Erledigt: {count} Datensatz geändert|Erledigt: {count} Datensätze geändert',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'danger.title': 'Danger zone',
  'danger.intro':
    'These actions only affect your own data and cannot be undone. Export your data first if you need it.',
  'danger.scoresTitle': 'Reset scores',
  'danger.scoresText':
    'Removes all title scores of one type including their history, for series also the season scores. Statuses, viewings and review texts stay.',
  'danger.scoresMovies': 'Reset film scores',
  'danger.scoresShows': 'Reset series scores',
  'danger.favoritesTitle': 'Remove favourites',
  'danger.favoritesText':
    'Removes all favourite films and series as well as favourite people, companies and networks. Statuses and scores stay.',
  'danger.favoritesButton': 'Remove all favourites',
  'danger.reviewsTitle': 'Delete reviews',
  'danger.reviewsText':
    'Deletes all your reviews including their likes and comments. Your scores stay in the library.',
  'danger.reviewsButton': 'Delete all reviews',
  'danger.messagesTitle': 'Delete community messages',
  'danger.messagesText':
    'Deletes all your community posts and comments, including those under reviews. “[Message was deleted]” replaces your text so other people’s replies stay; posts without replies disappear completely.',
  'danger.messagesButton': 'Delete all messages',
  'danger.listTitle': 'Delete list',
  'danger.listText':
    'Warning: permanently deletes all film or series entries with viewings, diary, progress, activity and the reviews of those titles. Custom lists keep public titles.',
  'danger.listMovies': 'Delete film list',
  'danger.listShows': 'Delete series list',
  'danger.affected': 'Affects {count} record|Affects {count} records',
  'danger.confirmText': 'This cannot be undone.',
  'danger.typeHint': 'Type {word} to confirm.',
  'danger.word': 'DELETE',
  'danger.done': 'Done: {count} record changed|Done: {count} records changed',
};
const fr: Messages = {
  'danger.title': 'Zone de danger',
  'danger.intro':
    'Ces actions ne concernent que vos propres données et sont irréversibles. Exportez vos données au préalable si nécessaire.',
  'danger.scoresTitle': 'Réinitialiser les notes',
  'danger.scoresText':
    'Supprime toutes les notes de titres d’un type avec leur historique, pour les séries aussi les notes de saison. Statuts, visionnages et textes de critiques restent.',
  'danger.scoresMovies': 'Réinitialiser les notes des films',
  'danger.scoresShows': 'Réinitialiser les notes des séries',
  'danger.favoritesTitle': 'Retirer les favoris',
  'danger.favoritesText':
    'Retire tous les films et séries favoris ainsi que les personnes, sociétés et chaînes favorites. Statuts et notes restent.',
  'danger.favoritesButton': 'Retirer tous les favoris',
  'danger.reviewsTitle': 'Supprimer les critiques',
  'danger.reviewsText':
    'Supprime toutes vos critiques avec leurs j’aime et commentaires. Vos notes restent dans la bibliothèque.',
  'danger.reviewsButton': 'Supprimer toutes les critiques',
  'danger.messagesTitle': 'Supprimer les messages de la communauté',
  'danger.messagesText':
    'Supprime toutes vos publications et commentaires, y compris sous les critiques. « [Message supprimé] » remplace votre texte afin que les réponses des autres restent ; les publications sans réponse disparaissent complètement.',
  'danger.messagesButton': 'Supprimer tous les messages',
  'danger.listTitle': 'Supprimer la liste',
  'danger.listText':
    'Attention : supprime définitivement toutes les entrées de films ou de séries avec visionnages, journal, progression, activité et les critiques de ces titres. Les listes personnelles gardent les titres publics.',
  'danger.listMovies': 'Supprimer la liste des films',
  'danger.listShows': 'Supprimer la liste des séries',
  'danger.affected': 'Concerne {count} élément|Concerne {count} éléments',
  'danger.confirmText': 'Cette action est irréversible.',
  'danger.typeHint': 'Saisissez {word} pour confirmer.',
  'danger.word': 'SUPPRIMER',
  'danger.done': 'Terminé : {count} élément modifié|Terminé : {count} éléments modifiés',
};
const es: Messages = {
  'danger.title': 'Zona de peligro',
  'danger.intro':
    'Estas acciones solo afectan a tus propios datos y no se pueden deshacer. Exporta tus datos antes si los necesitas.',
  'danger.scoresTitle': 'Restablecer puntuaciones',
  'danger.scoresText':
    'Elimina todas las puntuaciones de títulos de un tipo con su historial y, en series, también las de temporada. Estados, visionados y textos de reseñas se mantienen.',
  'danger.scoresMovies': 'Restablecer puntuaciones de películas',
  'danger.scoresShows': 'Restablecer puntuaciones de series',
  'danger.favoritesTitle': 'Quitar favoritos',
  'danger.favoritesText':
    'Quita todas las películas y series favoritas, así como personas, productoras y cadenas favoritas. Estados y puntuaciones se mantienen.',
  'danger.favoritesButton': 'Quitar todos los favoritos',
  'danger.reviewsTitle': 'Borrar reseñas',
  'danger.reviewsText':
    'Borra todas tus reseñas con sus me gusta y comentarios. Tus puntuaciones se quedan en la biblioteca.',
  'danger.reviewsButton': 'Borrar todas las reseñas',
  'danger.messagesTitle': 'Borrar mensajes de la comunidad',
  'danger.messagesText':
    'Borra todas tus publicaciones y comentarios, también bajo reseñas. «[Mensaje borrado]» sustituye tu texto para que las respuestas de otros se mantengan; las publicaciones sin respuestas desaparecen por completo.',
  'danger.messagesButton': 'Borrar todos los mensajes',
  'danger.listTitle': 'Borrar lista',
  'danger.listText':
    'Atención: borra de forma permanente todas las entradas de películas o series con visionados, diario, progreso, actividad y las reseñas de esos títulos. Las listas propias conservan los títulos públicos.',
  'danger.listMovies': 'Borrar lista de películas',
  'danger.listShows': 'Borrar lista de series',
  'danger.affected': 'Afecta a {count} registro|Afecta a {count} registros',
  'danger.confirmText': 'Esto no se puede deshacer.',
  'danger.typeHint': 'Escribe {word} para confirmar.',
  'danger.word': 'BORRAR',
  'danger.done': 'Hecho: {count} registro cambiado|Hecho: {count} registros cambiados',
};
const it: Messages = {
  'danger.title': 'Zona pericolosa',
  'danger.intro':
    'Queste azioni riguardano solo i tuoi dati e non si possono annullare. Se ti servono, esporta prima i tuoi dati.',
  'danger.scoresTitle': 'Azzera i punteggi',
  'danger.scoresText':
    'Rimuove tutti i punteggi dei titoli di un tipo con la loro cronologia e, per le serie, anche quelli delle stagioni. Stati, visioni e testi delle recensioni restano.',
  'danger.scoresMovies': 'Azzera i punteggi dei film',
  'danger.scoresShows': 'Azzera i punteggi delle serie',
  'danger.favoritesTitle': 'Rimuovi preferiti',
  'danger.favoritesText':
    'Rimuove tutti i film e le serie preferiti e anche persone, società e reti preferite. Stati e punteggi restano.',
  'danger.favoritesButton': 'Rimuovi tutti i preferiti',
  'danger.reviewsTitle': 'Elimina recensioni',
  'danger.reviewsText':
    'Elimina tutte le tue recensioni con i relativi mi piace e commenti. I tuoi punteggi restano nella libreria.',
  'danger.reviewsButton': 'Elimina tutte le recensioni',
  'danger.messagesTitle': 'Elimina i messaggi della community',
  'danger.messagesText':
    'Elimina tutti i tuoi post e commenti, anche sotto le recensioni. «[Messaggio eliminato]» sostituisce il tuo testo così le risposte degli altri restano; i post senza risposte scompaiono del tutto.',
  'danger.messagesButton': 'Elimina tutti i messaggi',
  'danger.listTitle': 'Elimina lista',
  'danger.listText':
    'Attenzione: elimina definitivamente tutte le voci di film o serie con visioni, diario, progresso, attività e le recensioni di quei titoli. Le liste personali mantengono i titoli pubblici.',
  'danger.listMovies': 'Elimina lista film',
  'danger.listShows': 'Elimina lista serie',
  'danger.affected': 'Riguarda {count} elemento|Riguarda {count} elementi',
  'danger.confirmText': 'Questa azione non si può annullare.',
  'danger.typeHint': 'Scrivi {word} per confermare.',
  'danger.word': 'ELIMINA',
  'danger.done': 'Fatto: {count} elemento modificato|Fatto: {count} elementi modificati',
};
export const dataResetMessages = { de, en, fr, es, it };
