/** Reviewing an import: pending decisions, automatic matches and the final overview. */
const de = {
  'transfer.merge.netflixOVERWRITE': 'Netflix-Verlauf gewinnt',
  'transfer.netflixKeepHint':
    'Status, Bewertungen und Notizen deiner Einträge bleiben, wie sie sind; es kommen nur neue Sichtungen und Folgen dazu.',
  'transfer.netflixOverwriteHint':
    'Geplante Titel, die du laut Netflix gesehen hast, werden zu „Gesehen“ bzw. „Schaue ich“. Andere Status bleiben, ebenso Bewertungen und Notizen – Netflix liefert keine.',
  'transfer.plannedMoves': 'Geplant → wird mit „Netflix-Verlauf gewinnt“ aktualisiert',
  'transfer.row.willMatch': 'Wird zugeordnet',
  'transfer.row.willSkip': 'Wird übersprungen',
  'transfer.row.auto': 'Automatisch',
  'transfer.autoPicked.single': 'Automatisch zugeordnet: der einzige passende Titel bei TMDB.',
  'transfer.autoPicked.netflix':
    'Automatisch zugeordnet: der einzige Vorschlag, der bei Netflix läuft.',
  'transfer.decisions': 'Vorgemerkte Zuordnungen',
  'transfer.decisionsPending': '{count} Entscheidung vorgemerkt|{count} Entscheidungen vorgemerkt',
  'transfer.decisionsDiscard': 'Verwerfen',
  'transfer.decisionsApply': 'Zuordnungen übernehmen',
  'transfer.decisionsFirst':
    'Übernimm zuerst deine vorgemerkten Zuordnungen; danach wird neu abgeglichen.',
  'transfer.overview.open': 'Übersicht ansehen und importieren ({count})',
  'transfer.progressMatching': '{done} von {total} Titeln abgeglichen',
  'transfer.progressImporting': '{done} von {total} Titeln übernommen',
  'transfer.overview.title': 'Das wird importiert',
  'transfer.overview.lead':
    'Entferne Häkchen bei Titeln, die du nicht übernehmen möchtest. Sie werden übersprungen.',
  'transfer.overview.selected': '{count} von {total} ausgewählt',
  'transfer.overview.onlyAuto': 'Nur automatisch zugeordnete ({count})',
  'transfer.overview.error': 'Die Liste konnte nicht geladen werden. Bitte versuche es erneut.',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'transfer.merge.netflixOVERWRITE': 'Netflix history wins',
  'transfer.netflixKeepHint':
    'Status, ratings and notes of your entries stay as they are; only new viewings and episodes are added.',
  'transfer.netflixOverwriteHint':
    'Planned titles you watched according to Netflix become “Watched” or “Watching”. Other statuses stay, as do ratings and notes – Netflix has none.',
  'transfer.plannedMoves': 'Planned → updated with “Netflix history wins”',
  'transfer.row.willMatch': 'Will be matched',
  'transfer.row.willSkip': 'Will be skipped',
  'transfer.row.auto': 'Automatic',
  'transfer.autoPicked.single': 'Matched automatically: the only fitting title on TMDB.',
  'transfer.autoPicked.netflix': 'Matched automatically: the only suggestion streaming on Netflix.',
  'transfer.decisions': 'Pending matches',
  'transfer.decisionsPending': '{count} decision pending|{count} decisions pending',
  'transfer.decisionsDiscard': 'Discard',
  'transfer.decisionsApply': 'Apply matches',
  'transfer.decisionsFirst': 'Apply your pending matches first; matching then runs again.',
  'transfer.overview.open': 'Review and import ({count})',
  'transfer.progressMatching': '{done} of {total} titles matched',
  'transfer.progressImporting': '{done} of {total} titles imported',
  'transfer.overview.title': 'What will be imported',
  'transfer.overview.lead': 'Untick titles you do not want to bring over. They are skipped.',
  'transfer.overview.selected': '{count} of {total} selected',
  'transfer.overview.onlyAuto': 'Only matched automatically ({count})',
  'transfer.overview.error': 'The list could not be loaded. Please try again.',
};
const fr: Messages = {
  'transfer.merge.netflixOVERWRITE': 'L’historique Netflix l’emporte',
  'transfer.netflixKeepHint':
    'Le statut, les notes et les remarques de tes entrées restent tels quels ; seuls de nouveaux visionnages et épisodes sont ajoutés.',
  'transfer.netflixOverwriteHint':
    'Les titres prévus que tu as vus selon Netflix passent à « Vu » ou « En cours ». Les autres statuts restent, tout comme les notes et remarques – Netflix n’en fournit pas.',
  'transfer.plannedMoves': 'Prévu → mis à jour avec « L’historique Netflix l’emporte »',
  'transfer.row.willMatch': 'Sera associé',
  'transfer.row.willSkip': 'Sera ignoré',
  'transfer.row.auto': 'Automatique',
  'transfer.autoPicked.single': 'Associé automatiquement : le seul titre correspondant sur TMDB.',
  'transfer.autoPicked.netflix':
    'Associé automatiquement : la seule suggestion disponible sur Netflix.',
  'transfer.decisions': 'Associations en attente',
  'transfer.decisionsPending': '{count} décision en attente|{count} décisions en attente',
  'transfer.decisionsDiscard': 'Annuler',
  'transfer.decisionsApply': 'Appliquer les associations',
  'transfer.decisionsFirst':
    'Applique d’abord tes associations en attente ; l’association est ensuite relancée.',
  'transfer.overview.open': 'Vérifier et importer ({count})',
  'transfer.progressMatching': '{done} titres sur {total} rapprochés',
  'transfer.progressImporting': '{done} titres sur {total} importés',
  'transfer.overview.title': 'Ce qui sera importé',
  'transfer.overview.lead': 'Décoche les titres que tu ne veux pas reprendre. Ils seront ignorés.',
  'transfer.overview.selected': '{count} sur {total} sélectionnés',
  'transfer.overview.onlyAuto': 'Seulement les associations automatiques ({count})',
  'transfer.overview.error': 'Impossible de charger la liste. Réessaie.',
};
const es: Messages = {
  'transfer.merge.netflixOVERWRITE': 'Gana el historial de Netflix',
  'transfer.netflixKeepHint':
    'El estado, las valoraciones y las notas de tus entradas se quedan como están; solo se añaden visionados y episodios nuevos.',
  'transfer.netflixOverwriteHint':
    'Los títulos planeados que viste según Netflix pasan a «Visto» o «Viendo». Los demás estados se mantienen, igual que valoraciones y notas: Netflix no tiene.',
  'transfer.plannedMoves': 'Planeado → se actualiza con «Gana el historial de Netflix»',
  'transfer.row.willMatch': 'Se asignará',
  'transfer.row.willSkip': 'Se omitirá',
  'transfer.row.auto': 'Automático',
  'transfer.autoPicked.single': 'Asignado automáticamente: el único título que encaja en TMDB.',
  'transfer.autoPicked.netflix':
    'Asignado automáticamente: la única sugerencia disponible en Netflix.',
  'transfer.decisions': 'Asignaciones pendientes',
  'transfer.decisionsPending': '{count} decisión pendiente|{count} decisiones pendientes',
  'transfer.decisionsDiscard': 'Descartar',
  'transfer.decisionsApply': 'Aplicar asignaciones',
  'transfer.decisionsFirst':
    'Aplica primero tus asignaciones pendientes; después se vuelve a comparar.',
  'transfer.overview.open': 'Revisar e importar ({count})',
  'transfer.progressMatching': '{done} de {total} títulos emparejados',
  'transfer.progressImporting': '{done} de {total} títulos importados',
  'transfer.overview.title': 'Esto se importará',
  'transfer.overview.lead': 'Desmarca los títulos que no quieras traer. Se omitirán.',
  'transfer.overview.selected': '{count} de {total} seleccionados',
  'transfer.overview.onlyAuto': 'Solo asignados automáticamente ({count})',
  'transfer.overview.error': 'No se pudo cargar la lista. Inténtalo de nuevo.',
};
const it: Messages = {
  'transfer.merge.netflixOVERWRITE': 'Vince la cronologia Netflix',
  'transfer.netflixKeepHint':
    'Stato, voti e note delle tue voci restano come sono; si aggiungono solo nuove visioni ed episodi.',
  'transfer.netflixOverwriteHint':
    'I titoli pianificati che hai visto secondo Netflix diventano «Visto» o «In corso». Gli altri stati restano, così come voti e note: Netflix non ne fornisce.',
  'transfer.plannedMoves': 'Pianificato → aggiornato con «Vince la cronologia Netflix»',
  'transfer.row.willMatch': 'Verrà abbinato',
  'transfer.row.willSkip': 'Verrà saltato',
  'transfer.row.auto': 'Automatico',
  'transfer.autoPicked.single': 'Abbinato automaticamente: l’unico titolo adatto su TMDB.',
  'transfer.autoPicked.netflix':
    'Abbinato automaticamente: l’unico suggerimento disponibile su Netflix.',
  'transfer.decisions': 'Abbinamenti in sospeso',
  'transfer.decisionsPending': '{count} decisione in sospeso|{count} decisioni in sospeso',
  'transfer.decisionsDiscard': 'Scarta',
  'transfer.decisionsApply': 'Applica abbinamenti',
  'transfer.decisionsFirst': 'Applica prima gli abbinamenti in sospeso; poi il confronto riparte.',
  'transfer.overview.open': 'Controlla e importa ({count})',
  'transfer.progressMatching': '{done} titoli abbinati su {total}',
  'transfer.progressImporting': '{done} titoli importati su {total}',
  'transfer.overview.title': 'Cosa verrà importato',
  'transfer.overview.lead': 'Togli la spunta ai titoli che non vuoi portare. Verranno saltati.',
  'transfer.overview.selected': '{count} di {total} selezionati',
  'transfer.overview.onlyAuto': 'Solo abbinati automaticamente ({count})',
  'transfer.overview.error': 'Impossibile caricare l’elenco. Riprova.',
};
export const transferReviewMessages = { de, en, fr, es, it };
