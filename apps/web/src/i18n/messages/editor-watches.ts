/** Editor: "planned" for titles with viewings, place of new viewings, catching up; poster shortcuts. */
const de = {
  'editor.plannedSeenTitle': 'Schon gesehen?',
  'editor.plannedSeenMovie':
    'Für diesen Film ist {count} Sichtung eingetragen.|Für diesen Film sind {count} Sichtungen eingetragen.',
  'editor.plannedSeenTv':
    '{count} Episode ist als gesehen markiert.|{count} Episoden sind als gesehen markiert.',
  'editor.plannedReset': 'Als ungesehen zurücksetzen',
  'editor.plannedResetHintMovie':
    '„Geplant“ heißt noch nicht gesehen: Beim Speichern werden die Sichtungen samt Tagebucheinträgen und die Datumsangaben entfernt.',
  'editor.plannedResetHintTv':
    '„Geplant“ heißt noch nicht gesehen: Beim Speichern wird der Fortschritt auf 0 gesetzt, die Episoden verschwinden aus dem Tagebuch und die Datumsangaben werden entfernt.',
  'editor.plannedKeepHint':
    'Die Sichtungen bleiben erhalten. Wenn du ihn nochmal schauen willst, passt „{status}“ besser.',
  'editor.watchesRemoved': 'Sichtungen werden beim Speichern entfernt.',
  'editor.placeWatch': 'Wo hast du ihn gesehen?',
  'editor.placeEpisodes': 'Wo hast du die neuen Episoden gesehen?',
  'editor.progressAllNow': 'Alle neuen Folgen gerade gesehen',
  'editor.progressCatchUpHint':
    'Nur die letzte Folge zählt als jetzt gesehen. Die übersprungene Folge wird ohne Datum nachgetragen: Sie zählt zur Gesamtzeit, aber nicht in Heatmap, Jahresrückblick und Aktivität.|Nur die letzte Folge zählt als jetzt gesehen. Die {count} übersprungenen Folgen werden ohne Datum nachgetragen: Sie zählen zur Gesamtzeit, aber nicht in Heatmap, Jahresrückblick und Aktivität.',
  'editor.progressAllNowHint':
    'Die neue Folge wird mit dem heutigen Datum eingetragen.|Alle {count} neuen Folgen werden mit dem heutigen Datum eingetragen.',
  'editor.recentWatches': 'Letzte Sichtungen',
  'card.quick': 'Schnellaktionen für {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': '{title} bearbeiten',
  'card.quickEditShort': 'Bearbeiten',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'editor.plannedSeenTitle': 'Already seen?',
  'editor.plannedSeenMovie':
    'This film has {count} viewing logged.|This film has {count} viewings logged.',
  'editor.plannedSeenTv':
    '{count} episode is marked as watched.|{count} episodes are marked as watched.',
  'editor.plannedReset': 'Reset to unwatched',
  'editor.plannedResetHintMovie':
    '“Planning” means not seen yet: saving removes the viewings, their diary entries and the dates.',
  'editor.plannedResetHintTv':
    '“Planning” means not seen yet: saving sets the progress to 0, removes the episodes from the diary and clears the dates.',
  'editor.plannedKeepHint':
    'The viewings are kept. If you want to watch it again, “{status}” fits better.',
  'editor.watchesRemoved': 'Viewings will be removed when you save.',
  'editor.placeWatch': 'Where did you watch it?',
  'editor.placeEpisodes': 'Where did you watch the new episodes?',
  'editor.progressAllNow': 'Watched all new episodes just now',
  'editor.progressCatchUpHint':
    'Only the last episode counts as watched now. The skipped episode is logged without a date: it counts towards total time, but not towards the heatmap, year in review and activity.|Only the last episode counts as watched now. The {count} skipped episodes are logged without a date: they count towards total time, but not towards the heatmap, year in review and activity.',
  'editor.progressAllNowHint':
    'The new episode is logged with today’s date.|All {count} new episodes are logged with today’s date.',
  'editor.recentWatches': 'Latest viewings',
  'card.quick': 'Quick actions for {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': 'Edit {title}',
  'card.quickEditShort': 'Edit',
};
const fr: Messages = {
  'editor.plannedSeenTitle': 'Déjà vu ?',
  'editor.plannedSeenMovie':
    '{count} visionnage est enregistré pour ce film.|{count} visionnages sont enregistrés pour ce film.',
  'editor.plannedSeenTv':
    '{count} épisode est marqué comme vu.|{count} épisodes sont marqués comme vus.',
  'editor.plannedReset': 'Remettre à non vu',
  'editor.plannedResetHintMovie':
    '« À voir » signifie pas encore vu : l’enregistrement supprime les visionnages, leurs entrées du journal et les dates.',
  'editor.plannedResetHintTv':
    '« À voir » signifie pas encore vu : l’enregistrement remet la progression à 0, retire les épisodes du journal et efface les dates.',
  'editor.plannedKeepHint':
    'Les visionnages sont conservés. Si tu veux le revoir, « {status} » convient mieux.',
  'editor.watchesRemoved': 'Les visionnages seront supprimés à l’enregistrement.',
  'editor.placeWatch': 'Où l’as-tu vu ?',
  'editor.placeEpisodes': 'Où as-tu vu les nouveaux épisodes ?',
  'editor.progressAllNow': 'Tous les nouveaux épisodes vus à l’instant',
  'editor.progressCatchUpHint':
    'Seul le dernier épisode compte comme vu maintenant. L’épisode sauté est ajouté sans date : il compte dans le temps total, mais pas dans la heatmap, le bilan de l’année ni l’activité.|Seul le dernier épisode compte comme vu maintenant. Les {count} épisodes sautés sont ajoutés sans date : ils comptent dans le temps total, mais pas dans la heatmap, le bilan de l’année ni l’activité.',
  'editor.progressAllNowHint':
    'Le nouvel épisode est enregistré à la date du jour.|Les {count} nouveaux épisodes sont enregistrés à la date du jour.',
  'editor.recentWatches': 'Derniers visionnages',
  'card.quick': 'Actions rapides pour {title}',
  'card.quickStatus': '{title} : {status}',
  'card.quickEdit': 'Modifier {title}',
  'card.quickEditShort': 'Modifier',
};
const es: Messages = {
  'editor.plannedSeenTitle': '¿Ya la has visto?',
  'editor.plannedSeenMovie':
    'Esta película tiene {count} visionado registrado.|Esta película tiene {count} visionados registrados.',
  'editor.plannedSeenTv':
    '{count} episodio está marcado como visto.|{count} episodios están marcados como vistos.',
  'editor.plannedReset': 'Restablecer como no vista',
  'editor.plannedResetHintMovie':
    '«Pendiente» significa que aún no la has visto: al guardar se eliminan los visionados, sus entradas del diario y las fechas.',
  'editor.plannedResetHintTv':
    '«Pendiente» significa que aún no la has visto: al guardar el progreso vuelve a 0, los episodios salen del diario y se borran las fechas.',
  'editor.plannedKeepHint':
    'Los visionados se conservan. Si quieres volver a verla, «{status}» encaja mejor.',
  'editor.watchesRemoved': 'Los visionados se eliminarán al guardar.',
  'editor.placeWatch': '¿Dónde la viste?',
  'editor.placeEpisodes': '¿Dónde viste los episodios nuevos?',
  'editor.progressAllNow': 'He visto ahora todos los episodios nuevos',
  'editor.progressCatchUpHint':
    'Solo el último episodio cuenta como visto ahora. El episodio saltado se registra sin fecha: cuenta para el tiempo total, pero no para el mapa de calor, el resumen del año ni la actividad.|Solo el último episodio cuenta como visto ahora. Los {count} episodios saltados se registran sin fecha: cuentan para el tiempo total, pero no para el mapa de calor, el resumen del año ni la actividad.',
  'editor.progressAllNowHint':
    'El episodio nuevo se registra con la fecha de hoy.|Los {count} episodios nuevos se registran con la fecha de hoy.',
  'editor.recentWatches': 'Últimos visionados',
  'card.quick': 'Acciones rápidas para {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': 'Editar {title}',
  'card.quickEditShort': 'Editar',
};
const it: Messages = {
  'editor.plannedSeenTitle': 'Già visto?',
  'editor.plannedSeenMovie':
    'Per questo film è registrata {count} visione.|Per questo film sono registrate {count} visioni.',
  'editor.plannedSeenTv':
    '{count} episodio è segnato come visto.|{count} episodi sono segnati come visti.',
  'editor.plannedReset': 'Reimposta come non visto',
  'editor.plannedResetHintMovie':
    '«Da vedere» significa non ancora visto: salvando vengono rimosse le visioni, le loro voci nel diario e le date.',
  'editor.plannedResetHintTv':
    '«Da vedere» significa non ancora visto: salvando il progresso torna a 0, gli episodi escono dal diario e le date vengono cancellate.',
  'editor.plannedKeepHint': 'Le visioni restano. Se vuoi rivederlo, «{status}» è più adatto.',
  'editor.watchesRemoved': 'Le visioni verranno rimosse al salvataggio.',
  'editor.placeWatch': 'Dove l’hai visto?',
  'editor.placeEpisodes': 'Dove hai visto i nuovi episodi?',
  'editor.progressAllNow': 'Ho appena visto tutti i nuovi episodi',
  'editor.progressCatchUpHint':
    'Solo l’ultimo episodio conta come visto ora. L’episodio saltato viene aggiunto senza data: conta per il tempo totale, ma non per la heatmap, il riepilogo dell’anno e l’attività.|Solo l’ultimo episodio conta come visto ora. I {count} episodi saltati vengono aggiunti senza data: contano per il tempo totale, ma non per la heatmap, il riepilogo dell’anno e l’attività.',
  'editor.progressAllNowHint':
    'Il nuovo episodio viene registrato con la data di oggi.|Tutti i {count} nuovi episodi vengono registrati con la data di oggi.',
  'editor.recentWatches': 'Ultime visioni',
  'card.quick': 'Azioni rapide per {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': 'Modifica {title}',
  'card.quickEditShort': 'Modifica',
};
export const editorWatchMessages = { de, en, fr, es, it };
