const de = {
  'watch.tonight': 'Heute schauen',
  'watch.intro': 'Bis zu drei Vorschläge aus deiner Bibliothek, die in deinen Abend passen.',
  'watch.budget': 'Wie viel Zeit hast du?',
  'watch.minutes': '{count} Minuten',
  'watch.continue': 'Deine Serie fortsetzen',
  'watch.planned': 'Aus deiner Planung',
  'watch.skip': 'Heute überspringen',
  'watch.fit': '{minutes} von {budget} Min. deines Abends',
  'watch.openEpisode': 'Zur Folge',
  'watch.openTitle': 'Zum Titel',
  'watch.reset': 'Übersprungene wieder zeigen',
  'watch.empty':
    'Gerade passt kein bekannter Film oder keine nächste Folge in dieses Zeitfenster. Probiere mehr Zeit oder ergänze deine geplanten Titel.',
  'watch.incomplete':
    'Titel ohne bekannte Laufzeit oder verlässlich bekannte nächste Folge werden ausgelassen. Episoden werden beim Öffnen der Staffel geladen.',
  'watch.availability': 'Prüfe die Streaming-Verfügbarkeit auf der Titelseite.',
  'watch.views': 'Gespeicherte Ansichten',
  'watch.saveView': 'Diese Filter speichern',
  'watch.viewName': 'Name der Ansicht',
  'watch.viewHint':
    'Privat in deinem Konto gespeichert. Die Ansicht zeigt immer die aktuellen Treffer dieser Filter.',
  'watch.maxRuntime': 'Maximale Titellaufzeit',
  'watch.saved': 'Ansicht gespeichert',
  'watch.deleteView': 'Ansicht „{name}“ löschen',
  'watch.capsules': 'Theorie-Zeitkapseln',
  'watch.capsuleIntro':
    'Was glaubst du, wie es weitergeht? Versiegle deine Vermutung bis zu einer späteren Folge. Nur du kannst sie sehen.',
  'watch.newCapsule': 'Vermutung festhalten',
  'watch.source': 'Nach welcher gesehenen Folge?',
  'watch.target': 'Nach welcher späteren Folge öffnen?',
  'watch.theory': 'Deine Vermutung',
  'watch.sealHint':
    'Nach dem Versiegeln kannst du den Text nicht mehr ändern oder lesen, bis du die gewählte Folge gesehen und die Kapsel geöffnet hast. Dein Kontoexport enthält auch versiegelte Texte.',
  'watch.seal': 'Zeitkapsel versiegeln',
  'watch.sealed': 'Zeitkapsel versiegelt',
  'watch.until': 'Versiegelt bis {episode}',
  'watch.from': 'Festgehalten nach {episode} · {date}',
  'watch.openCapsule': 'Zeitkapsel öffnen',
  'watch.capsuleEmpty':
    'Noch keine Zeitkapsel. Lade die gewünschten Staffeln und markiere eine Folge als gesehen, um deine erste Vermutung festzuhalten.',
  'watch.noEpisodes':
    'Lade zuerst die gewünschten Staffeln im Episodenbereich. Du brauchst eine gesehene und eine spätere ungesehene reguläre Folge.',
  'watch.deleteCapsule': 'Diese Zeitkapsel endgültig löschen?',
  'watch.blind': 'Blind bewerten',
  'watch.blindText':
    'TMDB- und Filmary-Durchschnittswerte ausblenden, bis du den jeweiligen Titel selbst bewertet hast. Episoden werden einzeln nach deiner Episodenwertung freigegeben. Texte von Rezensionen und Ranglisten können weiterhin Hinweise enthalten.',
  'watch.blindToggle': 'Erst meine Meinung bilden',
  'watch.blindScoreTitle': 'Community-Wertung verborgen',
  'watch.blindScoreHint': 'Erscheint nach deiner Bewertung',
  'watch.blindHidden':
    'Blind bewerten ist aktiv. Community-Wertungen erscheinen nach deiner eigenen Bewertung.',
} as const;
type Keys = keyof typeof de;
const en: Record<Keys, string> = {
  'watch.tonight': 'Watch tonight',
  'watch.intro': 'Up to three picks from your library that fit your evening.',
  'watch.budget': 'How much time do you have?',
  'watch.minutes': '{count} minutes',
  'watch.continue': 'Continue your show',
  'watch.planned': 'From your plans',
  'watch.skip': 'Skip for today',
  'watch.fit': '{minutes} of your {budget} min',
  'watch.openEpisode': 'Go to episode',
  'watch.openTitle': 'Go to title',
  'watch.reset': 'Show skipped picks again',
  'watch.empty':
    'No known film or next episode fits right now. Try more time or add titles to your plans.',
  'watch.incomplete':
    'Titles without a known runtime or reliable next episode are left out. Episodes load when you open a season.',
  'watch.availability': 'Check streaming availability on the title page.',
  'watch.views': 'Saved views',
  'watch.saveView': 'Save these filters',
  'watch.viewName': 'View name',
  'watch.viewHint':
    'Saved privately in your account. The view always shows the current matches for these filters.',
  'watch.maxRuntime': 'Maximum title runtime',
  'watch.saved': 'View saved',
  'watch.deleteView': 'Delete view “{name}”',
  'watch.capsules': 'Theory time capsules',
  'watch.capsuleIntro':
    'What happens next? Seal your prediction until a later episode. Only you can see it.',
  'watch.newCapsule': 'Record a prediction',
  'watch.source': 'After which watched episode?',
  'watch.target': 'Open after which later episode?',
  'watch.theory': 'Your prediction',
  'watch.sealHint':
    'Once sealed, you cannot edit or read the text until you have watched the chosen episode and opened the capsule. Your account export also includes sealed texts.',
  'watch.seal': 'Seal time capsule',
  'watch.sealed': 'Time capsule sealed',
  'watch.until': 'Sealed until {episode}',
  'watch.from': 'Recorded after {episode} · {date}',
  'watch.openCapsule': 'Open time capsule',
  'watch.capsuleEmpty':
    'No capsules yet. Load the relevant seasons and mark an episode watched to record your first prediction.',
  'watch.noEpisodes':
    'First load the relevant seasons in Episodes. You need a watched and a later unwatched regular episode.',
  'watch.deleteCapsule': 'Permanently delete this time capsule?',
  'watch.blind': 'Rate blind',
  'watch.blindText':
    'Hide TMDB and Filmary averages until you rate each title yourself. Episode scores unlock individually after your episode rating. Review text and rankings may still contain clues.',
  'watch.blindToggle': 'Form my own opinion first',
  'watch.blindScoreTitle': 'Community score hidden',
  'watch.blindScoreHint': 'Shows after your own rating',
  'watch.blindHidden': 'Blind rating is on. Community scores appear after your own rating.',
};
const fr: Record<Keys, string> = {
  'watch.tonight': 'À regarder ce soir',
  'watch.intro': 'Trois suggestions de votre bibliothèque adaptées à votre soirée.',
  'watch.budget': 'Combien de temps avez-vous ?',
  'watch.minutes': '{count} minutes',
  'watch.continue': 'Continuer votre série',
  'watch.planned': 'En attente dans votre liste',
  'watch.skip': 'Passer pour aujourd’hui',
  'watch.fit': '{minutes} sur vos {budget} min',
  'watch.openEpisode': 'Voir l’épisode',
  'watch.openTitle': 'Voir le titre',
  'watch.reset': 'Revoir les suggestions écartées',
  'watch.empty':
    'Aucun film connu ou prochain épisode ne convient. Essayez une durée plus longue ou ajoutez des titres à voir.',
  'watch.incomplete':
    'Les titres sans durée ou prochain épisode fiable sont exclus. Les épisodes se chargent en ouvrant une saison.',
  'watch.availability': 'Vérifiez la disponibilité sur la page du titre.',
  'watch.views': 'Vues enregistrées',
  'watch.saveView': 'Enregistrer ces filtres',
  'watch.viewName': 'Nom de la vue',
  'watch.viewHint':
    'Enregistrée en privé dans votre compte. La vue affiche les résultats actuels de ces filtres.',
  'watch.maxRuntime': 'Durée maximale du titre',
  'watch.saved': 'Vue enregistrée',
  'watch.deleteView': 'Supprimer la vue « {name} »',
  'watch.capsules': 'Capsules de théories',
  'watch.capsuleIntro':
    'Que va-t-il se passer ? Scellez votre théorie jusqu’à un épisode ultérieur. Elle reste privée.',
  'watch.newCapsule': 'Noter une théorie',
  'watch.source': 'Après quel épisode vu ?',
  'watch.target': 'Ouvrir après quel épisode ultérieur ?',
  'watch.theory': 'Votre théorie',
  'watch.sealHint':
    'Une fois scellé, le texte ne peut plus être modifié ni lu avant d’avoir vu l’épisode choisi et ouvert la capsule. L’export du compte inclut aussi les textes scellés.',
  'watch.seal': 'Sceller la capsule',
  'watch.sealed': 'Capsule scellée',
  'watch.until': 'Scellée jusqu’à {episode}',
  'watch.from': 'Notée après {episode} · {date}',
  'watch.openCapsule': 'Ouvrir la capsule',
  'watch.capsuleEmpty':
    'Aucune capsule. Chargez les saisons et marquez un épisode comme vu pour noter votre première théorie.',
  'watch.noEpisodes':
    'Chargez d’abord les saisons dans Épisodes. Il faut un épisode vu et un épisode régulier ultérieur non vu.',
  'watch.deleteCapsule': 'Supprimer définitivement cette capsule ?',
  'watch.blind': 'Noter à l’aveugle',
  'watch.blindText':
    'Masquer les moyennes TMDB et Filmary jusqu’à votre propre note du titre. Chaque épisode est dévoilé après votre note. Les critiques et classements peuvent encore donner des indices.',
  'watch.blindToggle': 'Me faire d’abord ma propre opinion',
  'watch.blindScoreTitle': 'Note communautaire masquée',
  'watch.blindScoreHint': 'Visible après ta propre note',
  'watch.blindHidden':
    'Notation à l’aveugle active. Les notes communautaires apparaissent après votre propre note.',
};
const es: Record<Keys, string> = {
  'watch.tonight': 'Qué ver esta noche',
  'watch.intro': 'Tres sugerencias de tu biblioteca que encajan en tu noche.',
  'watch.budget': '¿Cuánto tiempo tienes?',
  'watch.minutes': '{count} minutos',
  'watch.continue': 'Continuar tu serie',
  'watch.planned': 'Esperando en tu lista',
  'watch.skip': 'Omitir por hoy',
  'watch.fit': '{minutes} de tus {budget} min',
  'watch.openEpisode': 'Ir al episodio',
  'watch.openTitle': 'Ir al título',
  'watch.reset': 'Volver a mostrar las omitidas',
  'watch.empty':
    'Ninguna película conocida o próximo episodio encaja. Prueba más tiempo o añade títulos pendientes.',
  'watch.incomplete':
    'Se omiten títulos sin duración o próximo episodio fiable. Los episodios se cargan al abrir la temporada.',
  'watch.availability': 'Comprueba la disponibilidad en la página del título.',
  'watch.views': 'Vistas guardadas',
  'watch.saveView': 'Guardar estos filtros',
  'watch.viewName': 'Nombre de la vista',
  'watch.viewHint':
    'Guardada de forma privada en tu cuenta. La vista muestra los resultados actuales de estos filtros.',
  'watch.maxRuntime': 'Duración máxima del título',
  'watch.saved': 'Vista guardada',
  'watch.deleteView': 'Eliminar vista «{name}»',
  'watch.capsules': 'Cápsulas de teorías',
  'watch.capsuleIntro':
    '¿Qué pasará después? Sella tu teoría hasta un episodio posterior. Solo tú puedes verla.',
  'watch.newCapsule': 'Anotar una teoría',
  'watch.source': '¿Después de qué episodio visto?',
  'watch.target': '¿Abrir después de qué episodio posterior?',
  'watch.theory': 'Tu teoría',
  'watch.sealHint':
    'Una vez sellado, no podrás editar ni leer el texto hasta ver el episodio elegido y abrir la cápsula. La exportación de tu cuenta incluye los textos sellados.',
  'watch.seal': 'Sellar cápsula',
  'watch.sealed': 'Cápsula sellada',
  'watch.until': 'Sellada hasta {episode}',
  'watch.from': 'Anotada tras {episode} · {date}',
  'watch.openCapsule': 'Abrir cápsula',
  'watch.capsuleEmpty':
    'Aún no hay cápsulas. Carga las temporadas y marca un episodio como visto para anotar tu primera teoría.',
  'watch.noEpisodes':
    'Carga primero las temporadas en Episodios. Necesitas un episodio visto y otro regular posterior sin ver.',
  'watch.deleteCapsule': '¿Eliminar esta cápsula definitivamente?',
  'watch.blind': 'Valorar a ciegas',
  'watch.blindText':
    'Oculta las medias de TMDB y Filmary hasta valorar el título. Cada episodio se muestra después de tu valoración. Los textos de reseñas y rankings aún pueden dar pistas.',
  'watch.blindToggle': 'Formar primero mi propia opinión',
  'watch.blindScoreTitle': 'Nota de la comunidad oculta',
  'watch.blindScoreHint': 'Aparece tras tu valoración',
  'watch.blindHidden':
    'La valoración a ciegas está activa. Las notas de la comunidad aparecen después de la tuya.',
};
const it: Record<Keys, string> = {
  'watch.tonight': 'Cosa guardare stasera',
  'watch.intro': 'Tre proposte dalla tua raccolta adatte alla serata.',
  'watch.budget': 'Quanto tempo hai?',
  'watch.minutes': '{count} minuti',
  'watch.continue': 'Continua la tua serie',
  'watch.planned': 'In attesa nella tua lista',
  'watch.skip': 'Salta per oggi',
  'watch.fit': '{minutes} dei tuoi {budget} min',
  'watch.openEpisode': 'Vai all’episodio',
  'watch.openTitle': 'Vai al titolo',
  'watch.reset': 'Mostra di nuovo i titoli saltati',
  'watch.empty':
    'Nessun film noto o prossimo episodio rientra nel tempo. Prova una durata maggiore o aggiungi titoli da vedere.',
  'watch.incomplete':
    'I titoli senza durata o prossimo episodio affidabile sono esclusi. Gli episodi vengono caricati aprendo una stagione.',
  'watch.availability': 'Controlla la disponibilità nella pagina del titolo.',
  'watch.views': 'Viste salvate',
  'watch.saveView': 'Salva questi filtri',
  'watch.viewName': 'Nome della vista',
  'watch.viewHint':
    'Salvata privatamente nel tuo account. La vista mostra i risultati attuali di questi filtri.',
  'watch.maxRuntime': 'Durata massima del titolo',
  'watch.saved': 'Vista salvata',
  'watch.deleteView': 'Elimina vista «{name}»',
  'watch.capsules': 'Capsule delle teorie',
  'watch.capsuleIntro':
    'Cosa succederà? Sigilla la tua teoria fino a un episodio successivo. Solo tu puoi vederla.',
  'watch.newCapsule': 'Annota una teoria',
  'watch.source': 'Dopo quale episodio visto?',
  'watch.target': 'Aprire dopo quale episodio successivo?',
  'watch.theory': 'La tua teoria',
  'watch.sealHint':
    'Una volta sigillato, non puoi modificare o leggere il testo prima di aver visto l’episodio scelto e aperto la capsula. L’esportazione dell’account include anche i testi sigillati.',
  'watch.seal': 'Sigilla la capsula',
  'watch.sealed': 'Capsula sigillata',
  'watch.until': 'Sigillata fino a {episode}',
  'watch.from': 'Annotata dopo {episode} · {date}',
  'watch.openCapsule': 'Apri la capsula',
  'watch.capsuleEmpty':
    'Nessuna capsula. Carica le stagioni e segna un episodio come visto per annotare la prima teoria.',
  'watch.noEpisodes':
    'Carica prima le stagioni in Episodi. Servono un episodio visto e un episodio regolare successivo non visto.',
  'watch.deleteCapsule': 'Eliminare definitivamente questa capsula?',
  'watch.blind': 'Valuta alla cieca',
  'watch.blindText':
    'Nascondi le medie TMDB e Filmary finché non valuti il titolo. Ogni episodio si sblocca dopo il tuo voto. Recensioni e classifiche possono comunque dare indizi.',
  'watch.blindToggle': 'Formare prima la mia opinione',
  'watch.blindScoreTitle': 'Voto della community nascosto',
  'watch.blindScoreHint': 'Appare dopo il tuo voto',
  'watch.blindHidden':
    'Valutazione alla cieca attiva. I voti della community appaiono dopo il tuo voto.',
};
export const watchToolMessages = { de, en, fr, es, it };
