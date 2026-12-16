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
  'detail.rewatchedToday': 'Heute nochmal gesehen',
  'detail.watchedTodayAgain':
    '{title} heute nochmal gesehen? Für heute ist schon eine Sichtung eingetragen. Eine weitere zählt als Rewatch.',
  'detail.watchedTodayAgainAction': 'Weitere Sichtung eintragen',
  'toast.rewatchLogged': 'Rewatch eingetragen – jetzt {count} Sichtungen',
  'wd.with': 'Mit wem?',
  'wd.withHint':
    'Freund:innen werden benachrichtigt und können die Sichtung mit diesem Datum in ihr eigenes Tagebuch übernehmen. Freie Namen siehst nur du.',
  'wd.withHintEpisodes':
    'Freund:innen werden benachrichtigt; Folgen tragen sie über ihren eigenen Fortschritt ein. Freie Namen siehst nur du.',
  'wd.joinedFrom': 'von {name} übernommen',
  'notif.WATCH_TAG': 'hat dich bei einer Sichtung als Mitschauende:n eingetragen',
  'notif.typeWATCH_TAG': 'Gemeinsam geschaut',
  'notif.hintWATCH_TAG':
    'Freund:innen tragen dich bei einer Sichtung als Mitschauende:n ein. Du entscheidest, ob du sie übernimmst.',
  'notif.watchJoin': 'Auch eintragen',
  'notif.watchJoined': 'In deinem Tagebuch',
  'notif.watchJoinedToast': '{title} steht jetzt auch in deinem Tagebuch',
  'editor.recentWatches': 'Letzte Sichtungen',
  'editor.watches': 'Sichtungen',
  'editor.watchesInfo': 'So funktionieren Sichtungen',
  'editor.watchesInfoWhat':
    'Eine Sichtung ist ein einzelnes Anschauen. Sie steht mit Datum in deinem Tagebuch und zählt für Statistiken, Jahresrückblick und Meilensteine.',
  'editor.watchesInfoAuto':
    'Speicherst du einen Film als „Gesehen“, entsteht die erste Sichtung automatisch am Datum unter „Beendet“ (sonst „Begonnen“). Änderst du „Beendet“ später, wandert eine einzelne Sichtung mit.',
  'editor.watchesInfoMore':
    'Weitere Sichtungen – etwa Rewatches oder ein früheres Anschauen – fügst du selbst hinzu, auch nur mit Monat oder Jahr.',
  'editor.watchesInfoDates':
    'Ohne Datum zählt die Sichtung als Nachtrag: Sie geht in Gesamtzeit und Anzahl ein, aber nicht in Monats- und Wochentagsauswertungen. Ort und Notiz siehst nur du. Markierst du Freund:innen als Mitschauende, werden sie benachrichtigt und können die Sichtung übernehmen.',
  'editor.autoWatch': 'Wird beim Speichern mit dem Datum aus „{field}“ eingetragen.',
  'editor.autoWatchUndated':
    'Ohne Datum wird beim Speichern eine Sichtung als Nachtrag eingetragen. Mit „{field}“ landet sie mit Tag im Tagebuch.',
  'editor.moveWatch': 'Die Sichtung wird beim Speichern auf den {date} („{field}“) verschoben.',
  'editor.noWatchAuto':
    'Noch keine Sichtung. Mit dem Status „Gesehen“ entsteht sie aus dem Datum unter „{field}“.',
  'editor.addAnotherWatch': 'Weitere Sichtung',
  'editor.addWatchApply': 'Übernehmen',
  'editor.discardWatch': 'Sichtung verwerfen',
  'editor.watchNew': 'Neu',
  'card.quick': 'Schnellaktionen für {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': '{title} bearbeiten',
  'card.quickEditShort': 'Bearbeiten',
  'editor.watchSummary': '{count} Sichtung|{count} Sichtungen',
  'editor.rewatchSummary': '{count} Rewatch|{count} Rewatches',
  'editor.showWatchesInfo': 'So funktionieren Sichtungen bei Serien',
  'editor.showWatchesInfoWhat':
    'Jede gesehene Folge ist eine Sichtung. Sie entsteht, wenn du den Fortschritt erhöhst, und steht mit Datum im Tagebuch; mehrere Folgen auf einmal werden zu einem Eintrag zusammengefasst.',
  'editor.showWatchesInfoRewatch':
    'Rewatches zählen weitere komplette Durchläufe der Serie. Bei Filmen ergibt sich die Zahl von selbst: Jede Sichtung nach der ersten ist ein Rewatch.',
  'editor.showWatchesInfoDetails':
    'Ort, Notiz und Mitschauende trägst du über die Details einer Sichtung ein, für einzelne Folgen auch auf der Staffelseite.',
  'editor.noShowWatches':
    'Noch keine Folge gesehen. Erhöhst du den Fortschritt, entstehen die Sichtungen automatisch.',
  'editor.showWatchesMore': 'Alle weiteren Sichtungen findest du im Tagebuch.',
  'editor.restartPending':
    'Beim Speichern beginnt ein neuer Durchlauf; die bisherigen Sichtungen bleiben im Tagebuch.',
  'editor.privacyInfo': 'Wer sieht diesen Eintrag?',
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
  'detail.rewatchedToday': 'Watched again today',
  'detail.watchedTodayAgain':
    'Watched {title} again today? A viewing is already logged for today. Another one counts as a rewatch.',
  'detail.watchedTodayAgainAction': 'Log another viewing',
  'toast.rewatchLogged': 'Rewatch logged – now {count} viewings',
  'wd.with': 'Who with?',
  'wd.withHint':
    'Friends are notified and can add the viewing with this date to their own diary. Only you see free names.',
  'wd.withHintEpisodes':
    'Friends are notified; they log episodes through their own progress. Only you see free names.',
  'wd.joinedFrom': 'taken over from {name}',
  'notif.WATCH_TAG': 'noted you as watching along on a viewing',
  'notif.typeWATCH_TAG': 'Watched together',
  'notif.hintWATCH_TAG':
    'Friends note you as watching along on a viewing. You decide whether to add it.',
  'notif.watchJoin': 'Add to my diary',
  'notif.watchJoined': 'In your diary',
  'notif.watchJoinedToast': '{title} is now in your diary too',
  'editor.recentWatches': 'Latest viewings',
  'editor.watches': 'Viewings',
  'editor.watchesInfo': 'How viewings work',
  'editor.watchesInfoWhat':
    'A viewing is one time you watched it. It appears with its date in your diary and counts towards stats, your year in review and milestones.',
  'editor.watchesInfoAuto':
    'When you save a film as “Watched”, the first viewing is created automatically on the “Finished” date (otherwise “Started”). If you change “Finished” later, a single viewing moves with it.',
  'editor.watchesInfoMore':
    'Add further viewings yourself – rewatches or an earlier watch – even with just a month or year.',
  'editor.watchesInfoDates':
    'Without a date a viewing counts as catch-up: it adds to total time and counts, but not to monthly or weekday stats. Only you see a viewing’s place and note. Friends you note as watching along are notified and can add it.',
  'editor.autoWatch': 'Will be logged with the “{field}” date when you save.',
  'editor.autoWatchUndated':
    'Without a date, saving logs a catch-up viewing. With “{field}” it lands in your diary on that day.',
  'editor.moveWatch': 'Saving moves the viewing to {date} (“{field}”).',
  'editor.noWatchAuto':
    'No viewings yet. With the status “Watched” one is created from the “{field}” date.',
  'editor.addAnotherWatch': 'Another viewing',
  'editor.addWatchApply': 'Apply',
  'editor.discardWatch': 'Discard viewing',
  'editor.watchNew': 'New',
  'card.quick': 'Quick actions for {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': 'Edit {title}',
  'card.quickEditShort': 'Edit',
  'editor.watchSummary': '{count} viewing|{count} viewings',
  'editor.rewatchSummary': '{count} rewatch|{count} rewatches',
  'editor.showWatchesInfo': 'How viewings work for series',
  'editor.showWatchesInfoWhat':
    'Every episode you watch is a viewing. It is created when you raise the progress and appears with its date in your diary; several episodes at once are grouped into one entry.',
  'editor.showWatchesInfoRewatch':
    'Rewatches count further complete runs of the series. For films the number follows on its own: every viewing after the first is a rewatch.',
  'editor.showWatchesInfoDetails':
    "Add place, note and who watched along through a viewing's details, for single episodes also on the season page.",
  'editor.noShowWatches':
    'No episode watched yet. Raise the progress and the viewings are created automatically.',
  'editor.showWatchesMore': "You'll find all other viewings in your diary.",
  'editor.restartPending': 'Saving starts a new run; the earlier viewings stay in your diary.',
  'editor.privacyInfo': 'Who sees this entry?',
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
  'detail.rewatchedToday': 'Revu aujourd’hui',
  'detail.watchedTodayAgain':
    'Revu {title} aujourd’hui ? Un visionnage est déjà enregistré pour aujourd’hui. Un autre compte comme revisionnage.',
  'detail.watchedTodayAgainAction': 'Enregistrer un autre visionnage',
  'toast.rewatchLogged': 'Revisionnage enregistré – {count} visionnages',
  'wd.with': 'Avec qui ?',
  'wd.withHint':
    'Tes amis sont prévenus et peuvent ajouter ce visionnage, à cette date, à leur propre journal. Toi seul vois les noms libres.',
  'wd.withHintEpisodes':
    'Tes amis sont prévenus ; ils enregistrent les épisodes via leur propre progression. Toi seul vois les noms libres.',
  'wd.joinedFrom': 'repris de {name}',
  'notif.WATCH_TAG': 't’a indiqué comme spectateur d’un visionnage',
  'notif.typeWATCH_TAG': 'Vu ensemble',
  'notif.hintWATCH_TAG':
    'Tes amis t’indiquent comme spectateur d’un visionnage. Tu décides de l’ajouter ou non.',
  'notif.watchJoin': 'Ajouter à mon journal',
  'notif.watchJoined': 'Dans ton journal',
  'notif.watchJoinedToast': '{title} est maintenant aussi dans ton journal',
  'editor.recentWatches': 'Derniers visionnages',
  'editor.watches': 'Visionnages',
  'editor.watchesInfo': 'Comment fonctionnent les visionnages',
  'editor.watchesInfoWhat':
    'Un visionnage correspond à une fois où tu l’as regardé. Il apparaît daté dans ton journal et compte pour les statistiques, le bilan de l’année et les jalons.',
  'editor.watchesInfoAuto':
    'Quand tu enregistres un film comme « Vu », le premier visionnage est créé automatiquement à la date de « Terminé » (sinon « Commencé »). Si tu modifies « Terminé » ensuite, un visionnage unique suit.',
  'editor.watchesInfoMore':
    'Ajoute toi-même les autres visionnages – revisionnages ou visionnage antérieur – même avec seulement un mois ou une année.',
  'editor.watchesInfoDates':
    'Sans date, un visionnage compte comme rattrapage : il entre dans la durée totale et le nombre, mais pas dans les statistiques par mois ou par jour. Toi seul vois le lieu et la note d’un visionnage. Les amis indiqués comme spectateurs sont prévenus et peuvent l’ajouter.',
  'editor.autoWatch': 'Sera enregistré avec la date de « {field} » à l’enregistrement.',
  'editor.autoWatchUndated':
    'Sans date, l’enregistrement ajoute un visionnage de rattrapage. Avec « {field} », il apparaît daté dans ton journal.',
  'editor.moveWatch': 'L’enregistrement déplace le visionnage au {date} (« {field} »).',
  'editor.noWatchAuto':
    'Aucun visionnage. Avec le statut « Vu », il est créé à partir de la date de « {field} ».',
  'editor.addAnotherWatch': 'Autre visionnage',
  'editor.addWatchApply': 'Appliquer',
  'editor.discardWatch': 'Retirer le visionnage',
  'editor.watchNew': 'Nouveau',
  'card.quick': 'Actions rapides pour {title}',
  'card.quickStatus': '{title} : {status}',
  'card.quickEdit': 'Modifier {title}',
  'card.quickEditShort': 'Modifier',
  'editor.watchSummary': '{count} visionnage|{count} visionnages',
  'editor.rewatchSummary': '{count} revisionnage|{count} revisionnages',
  'editor.showWatchesInfo': 'Les visionnages des séries',
  'editor.showWatchesInfoWhat':
    'Chaque épisode vu est un visionnage. Il est créé quand tu augmentes la progression et apparaît avec sa date dans ton journal ; plusieurs épisodes à la fois forment une seule entrée.',
  'editor.showWatchesInfoRewatch':
    'Les revisionnages comptent les parcours complets supplémentaires de la série. Pour les films, le nombre se déduit tout seul : chaque visionnage après le premier est un revisionnage.',
  'editor.showWatchesInfoDetails':
    'Le lieu, la note et les personnes présentes s’ajoutent dans les détails d’un visionnage, pour un épisode aussi sur la page de la saison.',
  'editor.noShowWatches':
    'Aucun épisode vu pour l’instant. Augmente la progression et les visionnages sont créés automatiquement.',
  'editor.showWatchesMore': 'Tu trouveras tous les autres visionnages dans ton journal.',
  'editor.restartPending':
    'L’enregistrement lance un nouveau parcours ; les visionnages précédents restent dans ton journal.',
  'editor.privacyInfo': 'Qui voit cette entrée ?',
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
  'detail.rewatchedToday': 'Vista otra vez hoy',
  'detail.watchedTodayAgain':
    '¿Has vuelto a ver {title} hoy? Ya hay un visionado registrado hoy. Otro cuenta como revisionado.',
  'detail.watchedTodayAgainAction': 'Registrar otro visionado',
  'toast.rewatchLogged': 'Revisionado registrado – ya son {count} visionados',
  'wd.with': '¿Con quién?',
  'wd.withHint':
    'Tus amigos reciben un aviso y pueden añadir el visionado con esta fecha a su propio diario. Solo tú ves los nombres libres.',
  'wd.withHintEpisodes':
    'Tus amigos reciben un aviso; registran los episodios con su propio progreso. Solo tú ves los nombres libres.',
  'wd.joinedFrom': 'tomado de {name}',
  'notif.WATCH_TAG': 'te ha añadido como acompañante en un visionado',
  'notif.typeWATCH_TAG': 'Vistos juntos',
  'notif.hintWATCH_TAG':
    'Tus amigos te añaden como acompañante en un visionado. Tú decides si lo añades.',
  'notif.watchJoin': 'Añadir a mi diario',
  'notif.watchJoined': 'En tu diario',
  'notif.watchJoinedToast': '{title} ya está también en tu diario',
  'editor.recentWatches': 'Últimos visionados',
  'editor.watches': 'Visionados',
  'editor.watchesInfo': 'Cómo funcionan los visionados',
  'editor.watchesInfoWhat':
    'Un visionado es una vez que la viste. Aparece con su fecha en tu diario y cuenta para estadísticas, el resumen del año y los hitos.',
  'editor.watchesInfoAuto':
    'Al guardar una película como «Vista», el primer visionado se crea automáticamente en la fecha de «Terminado» (si no, «Empezado»). Si cambias «Terminado» después, un visionado único se mueve con esa fecha.',
  'editor.watchesInfoMore':
    'Añade tú los demás visionados – revisionados o uno anterior – aunque sea solo con mes o año.',
  'editor.watchesInfoDates':
    'Sin fecha, un visionado cuenta como puesta al día: suma al tiempo total y al número, pero no a las estadísticas por mes o día de la semana. Solo tú ves el lugar y la nota de un visionado. Los amigos que añadas como acompañantes reciben un aviso y pueden añadirlo.',
  'editor.autoWatch': 'Se registrará con la fecha de «{field}» al guardar.',
  'editor.autoWatchUndated':
    'Sin fecha, al guardar se registra un visionado de puesta al día. Con «{field}» aparece con su día en el diario.',
  'editor.moveWatch': 'Al guardar, el visionado pasa al {date} («{field}»).',
  'editor.noWatchAuto':
    'Aún no hay visionados. Con el estado «Vista» se crea a partir de la fecha de «{field}».',
  'editor.addAnotherWatch': 'Otro visionado',
  'editor.addWatchApply': 'Aplicar',
  'editor.discardWatch': 'Descartar visionado',
  'editor.watchNew': 'Nuevo',
  'card.quick': 'Acciones rápidas para {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': 'Editar {title}',
  'card.quickEditShort': 'Editar',
  'editor.watchSummary': '{count} visionado|{count} visionados',
  'editor.rewatchSummary': '{count} revisionado|{count} revisionados',
  'editor.showWatchesInfo': 'Así funcionan los visionados de series',
  'editor.showWatchesInfoWhat':
    'Cada episodio visto es un visionado. Se crea al aumentar el progreso y aparece con su fecha en tu diario; varios episodios a la vez forman una sola entrada.',
  'editor.showWatchesInfoRewatch':
    'Los revisionados cuentan recorridos completos adicionales de la serie. En las películas el número sale solo: cada visionado después del primero es un revisionado.',
  'editor.showWatchesInfoDetails':
    'El lugar, la nota y con quién la viste se añaden en los detalles de un visionado; para episodios sueltos, también en la página de la temporada.',
  'editor.noShowWatches':
    'Aún no has visto ningún episodio. Si aumentas el progreso, los visionados se crean automáticamente.',
  'editor.showWatchesMore': 'Encontrarás todos los demás visionados en tu diario.',
  'editor.restartPending':
    'Al guardar empieza un nuevo recorrido; los visionados anteriores se quedan en tu diario.',
  'editor.privacyInfo': '¿Quién ve esta entrada?',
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
  'detail.rewatchedToday': 'Rivisto oggi',
  'detail.watchedTodayAgain':
    'Hai rivisto {title} oggi? Per oggi c’è già una visione registrata. Un’altra conta come rewatch.',
  'detail.watchedTodayAgainAction': 'Registra un’altra visione',
  'toast.rewatchLogged': 'Rewatch registrato – ora {count} visioni',
  'wd.with': 'Con chi?',
  'wd.withHint':
    'Gli amici ricevono un avviso e possono aggiungere la visione con questa data al proprio diario. I nomi liberi li vedi solo tu.',
  'wd.withHintEpisodes':
    'Gli amici ricevono un avviso; registrano gli episodi con il proprio progresso. I nomi liberi li vedi solo tu.',
  'wd.joinedFrom': 'ripresa da {name}',
  'notif.WATCH_TAG': 'ti ha indicato come compagnia in una visione',
  'notif.typeWATCH_TAG': 'Visti insieme',
  'notif.hintWATCH_TAG':
    'Gli amici ti indicano come compagnia in una visione. Decidi tu se aggiungerla.',
  'notif.watchJoin': 'Aggiungi al mio diario',
  'notif.watchJoined': 'Nel tuo diario',
  'notif.watchJoinedToast': '{title} ora è anche nel tuo diario',
  'editor.recentWatches': 'Ultime visioni',
  'editor.watches': 'Visioni',
  'editor.watchesInfo': 'Come funzionano le visioni',
  'editor.watchesInfoWhat':
    'Una visione è una volta in cui l’hai guardato. Compare con la data nel tuo diario e conta per statistiche, riepilogo dell’anno e traguardi.',
  'editor.watchesInfoAuto':
    'Quando salvi un film come «Visto», la prima visione viene creata automaticamente alla data di «Finito» (altrimenti «Iniziato»). Se poi cambi «Finito», un’unica visione si sposta con essa.',
  'editor.watchesInfoMore':
    'Aggiungi tu le altre visioni – rewatch o una visione precedente – anche solo con mese o anno.',
  'editor.watchesInfoDates':
    'Senza data una visione conta come recupero: entra nel tempo totale e nel conteggio, ma non nelle statistiche per mese o giorno della settimana. Luogo e nota di una visione li vedi solo tu. Gli amici indicati come compagnia ricevono un avviso e possono aggiungerla.',
  'editor.autoWatch': 'Verrà registrata con la data di «{field}» al salvataggio.',
  'editor.autoWatchUndated':
    'Senza data, salvando viene registrata una visione di recupero. Con «{field}» finisce nel diario con il giorno.',
  'editor.moveWatch': 'Salvando, la visione passa al {date} («{field}»).',
  'editor.noWatchAuto':
    'Ancora nessuna visione. Con lo stato «Visto» viene creata dalla data di «{field}».',
  'editor.addAnotherWatch': 'Altra visione',
  'editor.addWatchApply': 'Applica',
  'editor.discardWatch': 'Scarta visione',
  'editor.watchNew': 'Nuova',
  'card.quick': 'Azioni rapide per {title}',
  'card.quickStatus': '{title}: {status}',
  'card.quickEdit': 'Modifica {title}',
  'card.quickEditShort': 'Modifica',
  'editor.watchSummary': '{count} visione|{count} visioni',
  'editor.rewatchSummary': '{count} rewatch|{count} rewatch',
  'editor.showWatchesInfo': 'Come funzionano le visioni delle serie',
  'editor.showWatchesInfoWhat':
    'Ogni episodio visto è una visione. Nasce quando aumenti il progresso e compare con la data nel diario; più episodi insieme formano una sola voce.',
  'editor.showWatchesInfoRewatch':
    'I rewatch contano ulteriori percorsi completi della serie. Per i film il numero viene da sé: ogni visione dopo la prima è un rewatch.',
  'editor.showWatchesInfoDetails':
    'Luogo, nota e chi guardava con te si aggiungono nei dettagli di una visione, per i singoli episodi anche nella pagina della stagione.',
  'editor.noShowWatches':
    'Nessun episodio visto finora. Aumentando il progresso, le visioni nascono automaticamente.',
  'editor.showWatchesMore': 'Tutte le altre visioni sono nel tuo diario.',
  'editor.restartPending':
    'Salvando inizia un nuovo percorso; le visioni precedenti restano nel diario.',
  'editor.privacyInfo': 'Chi vede questa voce?',
};
export const editorWatchMessages = { de, en, fr, es, it };
