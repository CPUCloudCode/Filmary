/** Archive restore beyond the film/TV library and spreadsheet episode columns, in five locales. */
const de = {
  'transfer.archive.title': 'Weitere Archivbereiche',
  'transfer.archive.hint':
    'Wähle, was zusätzlich zur Film- und Serienbibliothek wiederhergestellt wird. Vorhandenes wird nie überschrieben, und die Sichtbarkeit deines Profils und deiner Bereiche bleibt so, wie sie jetzt eingestellt ist.',
  'transfer.archive.area.settings': 'Einstellungen',
  'transfer.archive.area.settings.hint':
    'Darstellung, Bewertungsskala, Sprache, Zeitzone, Benachrichtigungen, Spoiler- und Statistikoptionen; die Profilbeschreibung nur, wenn deine leer ist.',
  'transfer.archive.area.books': 'Bücher',
  'transfer.archive.area.books.hint':
    'Bibliothekseinträge, Leselisten und Leseziele. Bücher werden über Katalog-ID, Open-Library-ID oder ISBN gefunden; fehlende Bücher werden übersprungen.',
  'transfer.archive.area.social': 'Social',
  'transfer.archive.area.social.hint':
    'Gefolgte und blockierte Profile, Lieblingspersonen und -rollen, Personenbewertungen. Folgen wird still wiederhergestellt, ohne Benachrichtigung. Freundschaften brauchen eine neue Anfrage.',
  'transfer.archive.area.planning': 'Planung',
  'transfer.archive.area.planning.hint':
    'Prioritäten, Wiedervorlagen, Termine, Tags, Kriterienwertungen, „Wo war ich?“-Notizen, Abos, gespeicherte Ansichten und ausgeblendete Vorschläge.',
  'transfer.archive.count': '{count} Einträge',
  'transfer.archive.result': '{applied} wiederhergestellt · {skipped} übersprungen',
  'transfer.archive.undone': '{count} zurückgenommen',
  'transfer.archive.details': 'Einträge anzeigen',
  'transfer.archive.status.PENDING': 'Vorgesehen',
  'transfer.archive.status.APPLIED': 'Wiederhergestellt',
  'transfer.archive.status.SKIPPED': 'Übersprungen',
  'transfer.archive.status.UNDONE': 'Zurückgenommen',
  'transfer.archive.confirmOnly': 'Archivbereiche wiederherstellen',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'transfer.archive.title': 'More archive areas',
  'transfer.archive.hint':
    'Choose what to restore in addition to the film and TV library. Existing data is never overwritten, and the visibility of your profile and sections stays as it is set now.',
  'transfer.archive.area.settings': 'Settings',
  'transfer.archive.area.settings.hint':
    'Appearance, rating scale, language, time zone, notifications, spoiler and statistics options; the profile description only if yours is empty.',
  'transfer.archive.area.books': 'Books',
  'transfer.archive.area.books.hint':
    'Library entries, reading lists and reading goals. Books are found by catalogue ID, Open Library ID or ISBN; missing books are skipped.',
  'transfer.archive.area.social': 'Social',
  'transfer.archive.area.social.hint':
    'Followed and blocked profiles, favourite people and roles, person ratings. Follows are restored quietly, without a notification. Friendships need a new request.',
  'transfer.archive.area.planning': 'Planning',
  'transfer.archive.area.planning.hint':
    'Priorities, snoozes, dates, tags, criteria scores, “Where was I?” notes, subscriptions, saved views and hidden suggestions.',
  'transfer.archive.count': '{count} items',
  'transfer.archive.result': '{applied} restored · {skipped} skipped',
  'transfer.archive.undone': '{count} undone',
  'transfer.archive.details': 'Show items',
  'transfer.archive.status.PENDING': 'Planned',
  'transfer.archive.status.APPLIED': 'Restored',
  'transfer.archive.status.SKIPPED': 'Skipped',
  'transfer.archive.status.UNDONE': 'Undone',
  'transfer.archive.confirmOnly': 'Restore archive areas',
};
const fr: Messages = {
  'transfer.archive.title': 'Autres parties de l’archive',
  'transfer.archive.hint':
    'Choisissez ce qui est restauré en plus de la bibliothèque de films et séries. Rien d’existant n’est écrasé et la visibilité de votre profil et de vos sections reste telle qu’elle est réglée.',
  'transfer.archive.area.settings': 'Réglages',
  'transfer.archive.area.settings.hint':
    'Apparence, échelle de notes, langue, fuseau horaire, notifications, options de spoilers et de statistiques ; la description du profil seulement si la vôtre est vide.',
  'transfer.archive.area.books': 'Livres',
  'transfer.archive.area.books.hint':
    'Entrées de bibliothèque, listes et objectifs de lecture. Les livres sont retrouvés par ID de catalogue, ID Open Library ou ISBN ; les livres absents sont ignorés.',
  'transfer.archive.area.social': 'Social',
  'transfer.archive.area.social.hint':
    'Profils suivis et bloqués, personnes et rôles favoris, notes de personnes. Les abonnements sont restaurés discrètement, sans notification. Les amitiés demandent une nouvelle demande.',
  'transfer.archive.area.planning': 'Planification',
  'transfer.archive.area.planning.hint':
    'Priorités, reports, dates, tags, notes par critères, notes « Où en étais-je ? », abonnements, vues enregistrées et suggestions masquées.',
  'transfer.archive.count': '{count} éléments',
  'transfer.archive.result': '{applied} restaurés · {skipped} ignorés',
  'transfer.archive.undone': '{count} annulés',
  'transfer.archive.details': 'Afficher les éléments',
  'transfer.archive.status.PENDING': 'Prévu',
  'transfer.archive.status.APPLIED': 'Restauré',
  'transfer.archive.status.SKIPPED': 'Ignoré',
  'transfer.archive.status.UNDONE': 'Annulé',
  'transfer.archive.confirmOnly': 'Restaurer les parties de l’archive',
};
const es: Messages = {
  'transfer.archive.title': 'Más partes del archivo',
  'transfer.archive.hint':
    'Elige qué restaurar además de la biblioteca de películas y series. Nada existente se sobrescribe y la visibilidad de tu perfil y tus secciones se queda como está ahora.',
  'transfer.archive.area.settings': 'Ajustes',
  'transfer.archive.area.settings.hint':
    'Apariencia, escala de puntuación, idioma, zona horaria, notificaciones, opciones de spoilers y estadísticas; la descripción del perfil solo si la tuya está vacía.',
  'transfer.archive.area.books': 'Libros',
  'transfer.archive.area.books.hint':
    'Entradas de biblioteca, listas y objetivos de lectura. Los libros se buscan por ID de catálogo, ID de Open Library o ISBN; los que faltan se omiten.',
  'transfer.archive.area.social': 'Social',
  'transfer.archive.area.social.hint':
    'Perfiles seguidos y bloqueados, personas y papeles favoritos, puntuaciones de personas. Los seguimientos se restauran sin notificación. Las amistades necesitan una nueva solicitud.',
  'transfer.archive.area.planning': 'Planificación',
  'transfer.archive.area.planning.hint':
    'Prioridades, aplazamientos, fechas, etiquetas, puntuaciones por criterios, notas «¿Dónde me quedé?», suscripciones, vistas guardadas y sugerencias ocultas.',
  'transfer.archive.count': '{count} elementos',
  'transfer.archive.result': '{applied} restaurados · {skipped} omitidos',
  'transfer.archive.undone': '{count} deshechos',
  'transfer.archive.details': 'Mostrar elementos',
  'transfer.archive.status.PENDING': 'Previsto',
  'transfer.archive.status.APPLIED': 'Restaurado',
  'transfer.archive.status.SKIPPED': 'Omitido',
  'transfer.archive.status.UNDONE': 'Deshecho',
  'transfer.archive.confirmOnly': 'Restaurar partes del archivo',
};
const it: Messages = {
  'transfer.archive.title': 'Altre parti dell’archivio',
  'transfer.archive.hint':
    'Scegli cosa ripristinare oltre alla libreria di film e serie. Nulla di esistente viene sovrascritto e la visibilità del tuo profilo e delle sezioni resta com’è impostata ora.',
  'transfer.archive.area.settings': 'Impostazioni',
  'transfer.archive.area.settings.hint':
    'Aspetto, scala dei voti, lingua, fuso orario, notifiche, opzioni spoiler e statistiche; la descrizione del profilo solo se la tua è vuota.',
  'transfer.archive.area.books': 'Libri',
  'transfer.archive.area.books.hint':
    'Voci della libreria, liste e obiettivi di lettura. I libri vengono trovati tramite ID di catalogo, ID Open Library o ISBN; quelli mancanti vengono saltati.',
  'transfer.archive.area.social': 'Social',
  'transfer.archive.area.social.hint':
    'Profili seguiti e bloccati, persone e ruoli preferiti, voti alle persone. I follow vengono ripristinati senza notifica. Le amicizie richiedono una nuova richiesta.',
  'transfer.archive.area.planning': 'Pianificazione',
  'transfer.archive.area.planning.hint':
    'Priorità, rinvii, date, tag, voti per criteri, note «Dove ero rimasto?», abbonamenti, viste salvate e suggerimenti nascosti.',
  'transfer.archive.count': '{count} elementi',
  'transfer.archive.result': '{applied} ripristinati · {skipped} saltati',
  'transfer.archive.undone': '{count} annullati',
  'transfer.archive.details': 'Mostra elementi',
  'transfer.archive.status.PENDING': 'Previsto',
  'transfer.archive.status.APPLIED': 'Ripristinato',
  'transfer.archive.status.SKIPPED': 'Saltato',
  'transfer.archive.status.UNDONE': 'Annullato',
  'transfer.archive.confirmOnly': 'Ripristina parti dell’archivio',
};
export const transferArchiveMessages = { de, en, fr, es, it };
