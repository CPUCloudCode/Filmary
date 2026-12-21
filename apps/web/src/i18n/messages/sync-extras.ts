const de = {
  'syncextras.title': 'Listen und Folgenbewertungen',
  'syncextras.episodeRatings': 'Folgenbewertungen',
  'syncextras.episodeRatingsHint':
    'Wertungen einzelner Folgen. Übernommen werden nur Folgen, die in Taleshelf als gesehen markiert sind.',
  'syncextras.lists': 'Eigene Listen',
  'syncextras.listsHint':
    'Gleichnamige Listen werden verknüpft, fehlende privat angelegt. Ganze Listen werden nie gelöscht.',
  'syncextras.count.episodeRatingsIn': 'Folgenbewertungen übernommen',
  'syncextras.count.episodeRatingsOut': 'Folgenbewertungen gesendet',
  'syncextras.count.episodeRatingsRemoved': 'Folgenbewertungen entfernt',
  'syncextras.count.episodeRatingConflicts': 'Abweichende Folgenbewertungen',
  'syncextras.count.episodeRatingsSkipped': 'Folgenbewertungen ohne gesehene Folge',
  'syncextras.count.listsPaired': 'Verknüpfte Listen',
  'syncextras.count.listsCreatedHere': 'Listen in Taleshelf angelegt',
  'syncextras.count.listsCreatedThere': 'Listen bei {name} angelegt',
  'syncextras.count.listItemsIn': 'Listeneinträge übernommen',
  'syncextras.count.listItemsOut': 'Listeneinträge gesendet',
  'syncextras.count.listItemsRemoved': 'Listeneinträge entfernt',
  'syncextras.count.listConflicts': 'Abweichende Listeneinträge',
  'syncextras.count.listItemsSkipped': 'Nicht übertragbare Listeneinträge',
  'syncextras.conflictHint':
    'Abweichungen bleiben unverändert, bis eine Seite nachgibt oder die Konfliktregel eine Seite vorzieht.',
  'tmdblists.needsApproval':
    'TMDB verlangt für eigene Listen eine zusätzliche Freigabe. Ohne sie bleiben Listen außen vor.',
  'tmdblists.approve': 'Listen bei TMDB freigeben',
  'tmdblists.granted': 'Listen-Freigabe aktiv',
  'tmdblists.revoke': 'Freigabe widerrufen',
  'tmdblists.revokeConfirm':
    'Listen-Freigabe bei TMDB widerrufen? Der Listen-Abgleich wird ausgeschaltet, deine Listen bleiben auf beiden Seiten erhalten.',
  'tmdblists.revoked': 'Listen-Freigabe widerrufen',
  'tmdblists.result.connected': 'Listen bei TMDB freigegeben',
  'tmdblists.result.denied': 'Die Listen-Freigabe wurde nicht erteilt.',
  'tmdblists.result.expired': 'Die Freigabe-Anfrage ist abgelaufen. Bitte erneut starten.',
  'tmdblists.result.failed': 'Die Listen-Freigabe hat nicht geklappt. Bitte erneut versuchen.',
  'tmdblists.result.busy': 'Ein Abgleich läuft gerade. Bitte danach erneut freigeben.',
  'tmdblists.result.mismatch':
    'Die Freigabe stammt von einem anderen TMDB-Konto als dem hier verbundenen.',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'syncextras.title': 'Lists and episode ratings',
  'syncextras.episodeRatings': 'Episode ratings',
  'syncextras.episodeRatingsHint':
    'Scores for single episodes. Only episodes marked as watched in Taleshelf are taken over.',
  'syncextras.lists': 'Own lists',
  'syncextras.listsHint':
    'Lists with the same name are paired, missing ones are created as private. Whole lists are never deleted.',
  'syncextras.count.episodeRatingsIn': 'Episode ratings taken over',
  'syncextras.count.episodeRatingsOut': 'Episode ratings sent',
  'syncextras.count.episodeRatingsRemoved': 'Episode ratings removed',
  'syncextras.count.episodeRatingConflicts': 'Differing episode ratings',
  'syncextras.count.episodeRatingsSkipped': 'Episode ratings without a watched episode',
  'syncextras.count.listsPaired': 'Paired lists',
  'syncextras.count.listsCreatedHere': 'Lists created in Taleshelf',
  'syncextras.count.listsCreatedThere': 'Lists created on {name}',
  'syncextras.count.listItemsIn': 'List items taken over',
  'syncextras.count.listItemsOut': 'List items sent',
  'syncextras.count.listItemsRemoved': 'List items removed',
  'syncextras.count.listConflicts': 'Differing list items',
  'syncextras.count.listItemsSkipped': 'List items that could not be transferred',
  'syncextras.conflictHint':
    'Differences stay as they are until one side gives way or the conflict rule prefers a side.',
  'tmdblists.needsApproval':
    'TMDB asks for a separate approval for own lists. Without it, lists are left out.',
  'tmdblists.approve': 'Approve lists on TMDB',
  'tmdblists.granted': 'List approval active',
  'tmdblists.revoke': 'Revoke approval',
  'tmdblists.revokeConfirm':
    'Revoke the list approval on TMDB? List sync is turned off; your lists stay on both sides.',
  'tmdblists.revoked': 'List approval revoked',
  'tmdblists.result.connected': 'Lists approved on TMDB',
  'tmdblists.result.denied': 'The list approval was not granted.',
  'tmdblists.result.expired': 'The approval request expired. Please start again.',
  'tmdblists.result.failed': 'The list approval did not work. Please try again.',
  'tmdblists.result.busy': 'A sync is running. Please approve again afterwards.',
  'tmdblists.result.mismatch':
    'The approval comes from a different TMDB account than the one connected here.',
};
const fr: Messages = {
  'syncextras.title': 'Listes et notes d’épisodes',
  'syncextras.episodeRatings': 'Notes d’épisodes',
  'syncextras.episodeRatingsHint':
    'Notes d’épisodes individuels. Seuls les épisodes marqués comme vus dans Taleshelf sont repris.',
  'syncextras.lists': 'Listes personnelles',
  'syncextras.listsHint':
    'Les listes de même nom sont associées, celles qui manquent sont créées en privé. Aucune liste entière n’est jamais supprimée.',
  'syncextras.count.episodeRatingsIn': 'Notes d’épisodes reprises',
  'syncextras.count.episodeRatingsOut': 'Notes d’épisodes envoyées',
  'syncextras.count.episodeRatingsRemoved': 'Notes d’épisodes retirées',
  'syncextras.count.episodeRatingConflicts': 'Notes d’épisodes divergentes',
  'syncextras.count.episodeRatingsSkipped': 'Notes d’épisodes sans épisode vu',
  'syncextras.count.listsPaired': 'Listes associées',
  'syncextras.count.listsCreatedHere': 'Listes créées dans Taleshelf',
  'syncextras.count.listsCreatedThere': 'Listes créées sur {name}',
  'syncextras.count.listItemsIn': 'Éléments de liste repris',
  'syncextras.count.listItemsOut': 'Éléments de liste envoyés',
  'syncextras.count.listItemsRemoved': 'Éléments de liste retirés',
  'syncextras.count.listConflicts': 'Éléments de liste divergents',
  'syncextras.count.listItemsSkipped': 'Éléments de liste non transférables',
  'syncextras.conflictHint':
    'Les divergences restent telles quelles jusqu’à ce qu’un côté cède ou que la règle de conflit en privilégie un.',
  'tmdblists.needsApproval':
    'TMDB demande une autorisation distincte pour les listes personnelles. Sans elle, les listes sont ignorées.',
  'tmdblists.approve': 'Autoriser les listes sur TMDB',
  'tmdblists.granted': 'Autorisation des listes active',
  'tmdblists.revoke': 'Révoquer l’autorisation',
  'tmdblists.revokeConfirm':
    'Révoquer l’autorisation des listes sur TMDB ? La synchronisation des listes est désactivée ; vos listes restent des deux côtés.',
  'tmdblists.revoked': 'Autorisation des listes révoquée',
  'tmdblists.result.connected': 'Listes autorisées sur TMDB',
  'tmdblists.result.denied': 'L’autorisation des listes n’a pas été accordée.',
  'tmdblists.result.expired': 'La demande d’autorisation a expiré. Recommence.',
  'tmdblists.result.failed': 'L’autorisation des listes a échoué. Réessaie.',
  'tmdblists.result.busy': 'Une synchronisation est en cours. Autorise à nouveau ensuite.',
  'tmdblists.result.mismatch':
    'L’autorisation provient d’un autre compte TMDB que celui connecté ici.',
};
const es: Messages = {
  'syncextras.title': 'Listas y valoraciones de episodios',
  'syncextras.episodeRatings': 'Valoraciones de episodios',
  'syncextras.episodeRatingsHint':
    'Valoraciones de episodios sueltos. Solo se adoptan episodios marcados como vistos en Taleshelf.',
  'syncextras.lists': 'Listas propias',
  'syncextras.listsHint':
    'Las listas con el mismo nombre se vinculan y las que faltan se crean como privadas. Nunca se borran listas enteras.',
  'syncextras.count.episodeRatingsIn': 'Valoraciones de episodios adoptadas',
  'syncextras.count.episodeRatingsOut': 'Valoraciones de episodios enviadas',
  'syncextras.count.episodeRatingsRemoved': 'Valoraciones de episodios eliminadas',
  'syncextras.count.episodeRatingConflicts': 'Valoraciones de episodios distintas',
  'syncextras.count.episodeRatingsSkipped': 'Valoraciones de episodios sin episodio visto',
  'syncextras.count.listsPaired': 'Listas vinculadas',
  'syncextras.count.listsCreatedHere': 'Listas creadas en Taleshelf',
  'syncextras.count.listsCreatedThere': 'Listas creadas en {name}',
  'syncextras.count.listItemsIn': 'Elementos de lista adoptados',
  'syncextras.count.listItemsOut': 'Elementos de lista enviados',
  'syncextras.count.listItemsRemoved': 'Elementos de lista eliminados',
  'syncextras.count.listConflicts': 'Elementos de lista distintos',
  'syncextras.count.listItemsSkipped': 'Elementos de lista no transferibles',
  'syncextras.conflictHint':
    'Las diferencias se mantienen hasta que un lado ceda o la regla de conflicto prefiera uno.',
  'tmdblists.needsApproval':
    'TMDB pide una autorización aparte para las listas propias. Sin ella, las listas quedan fuera.',
  'tmdblists.approve': 'Autorizar listas en TMDB',
  'tmdblists.granted': 'Autorización de listas activa',
  'tmdblists.revoke': 'Revocar autorización',
  'tmdblists.revokeConfirm':
    '¿Revocar la autorización de listas en TMDB? La sincronización de listas se desactiva; tus listas se conservan en ambos lados.',
  'tmdblists.revoked': 'Autorización de listas revocada',
  'tmdblists.result.connected': 'Listas autorizadas en TMDB',
  'tmdblists.result.denied': 'No se concedió la autorización de listas.',
  'tmdblists.result.expired': 'La solicitud de autorización caducó. Vuelve a empezar.',
  'tmdblists.result.failed': 'La autorización de listas no funcionó. Inténtalo de nuevo.',
  'tmdblists.result.busy': 'Hay una sincronización en curso. Vuelve a autorizar después.',
  'tmdblists.result.mismatch':
    'La autorización procede de otra cuenta de TMDB distinta de la conectada aquí.',
};
const it: Messages = {
  'syncextras.title': 'Liste e voti degli episodi',
  'syncextras.episodeRatings': 'Voti degli episodi',
  'syncextras.episodeRatingsHint':
    'Voti dei singoli episodi. Vengono ripresi solo gli episodi segnati come visti in Taleshelf.',
  'syncextras.lists': 'Liste personali',
  'syncextras.listsHint':
    'Le liste con lo stesso nome vengono collegate, quelle mancanti create come private. Le liste intere non vengono mai eliminate.',
  'syncextras.count.episodeRatingsIn': 'Voti degli episodi ripresi',
  'syncextras.count.episodeRatingsOut': 'Voti degli episodi inviati',
  'syncextras.count.episodeRatingsRemoved': 'Voti degli episodi rimossi',
  'syncextras.count.episodeRatingConflicts': 'Voti degli episodi diversi',
  'syncextras.count.episodeRatingsSkipped': 'Voti di episodi non visti',
  'syncextras.count.listsPaired': 'Liste collegate',
  'syncextras.count.listsCreatedHere': 'Liste create in Taleshelf',
  'syncextras.count.listsCreatedThere': 'Liste create su {name}',
  'syncextras.count.listItemsIn': 'Elementi di lista ripresi',
  'syncextras.count.listItemsOut': 'Elementi di lista inviati',
  'syncextras.count.listItemsRemoved': 'Elementi di lista rimossi',
  'syncextras.count.listConflicts': 'Elementi di lista diversi',
  'syncextras.count.listItemsSkipped': 'Elementi di lista non trasferibili',
  'syncextras.conflictHint':
    'Le differenze restano finché un lato non cede o la regola sui conflitti ne preferisce uno.',
  'tmdblists.needsApproval':
    'TMDB richiede un’autorizzazione a parte per le liste personali. Senza, le liste restano escluse.',
  'tmdblists.approve': 'Autorizza le liste su TMDB',
  'tmdblists.granted': 'Autorizzazione liste attiva',
  'tmdblists.revoke': 'Revoca autorizzazione',
  'tmdblists.revokeConfirm':
    'Revocare l’autorizzazione delle liste su TMDB? La sincronizzazione delle liste viene disattivata; le tue liste restano su entrambi i lati.',
  'tmdblists.revoked': 'Autorizzazione liste revocata',
  'tmdblists.result.connected': 'Liste autorizzate su TMDB',
  'tmdblists.result.denied': 'L’autorizzazione delle liste non è stata concessa.',
  'tmdblists.result.expired': 'La richiesta di autorizzazione è scaduta. Ricomincia.',
  'tmdblists.result.failed': 'L’autorizzazione delle liste non è riuscita. Riprova.',
  'tmdblists.result.busy': 'È in corso una sincronizzazione. Autorizza di nuovo al termine.',
  'tmdblists.result.mismatch':
    'L’autorizzazione proviene da un account TMDB diverso da quello collegato qui.',
};
export const syncExtrasMessages = { de, en, fr, es, it };
