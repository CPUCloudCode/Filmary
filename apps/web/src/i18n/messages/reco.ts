/** Recommendations from friends and friends on title pages. */
const de = {
  'reco.title': 'Von Freund:innen empfohlen',
  'reco.intro':
    'Titel, die dir Freund:innen beim Teilen vorgeschlagen haben – filterbar nach Freund:innen. Abgeschlossene verschwinden von selbst.',
  'reco.login': 'Melde dich an, um zu sehen, was dir Freund:innen empfehlen.',
  'reco.all': '{count} ansehen|Alle {count} ansehen',
  'reco.from': 'Empfohlen von {name}',
  'reco.fromMany':
    'Empfohlen von {name} und {count} weiteren Person|Empfohlen von {name} und {count} weiteren Personen',
  'reco.done': 'Erledigt',
  'reco.doneHint':
    'Aus der Liste nehmen – der Titel bleibt in deiner Bibliothek, falls er dort ist.',
  'reco.dismissed': 'Empfehlung erledigt',
  'reco.remove': 'Entfernen',
  'reco.removeHint': 'Nur die Empfehlung von {name} entfernen',
  'reco.removed': 'Empfehlung entfernt',
  'reco.clear': 'Alle entfernen',
  'reco.clearConfirm':
    'Alle Empfehlungen von {name} entfernen? Die Titel bleiben in deiner Bibliothek, falls sie dort sind.',
  'reco.cleared': 'Empfehlungen von {name} entfernt',
  'reco.friendCount': '{count} Titel|{count} Titel',
  'reco.byFriend': 'Nach Freund:in filtern',
  'reco.everyone': 'Alle',
  'reco.viewLabel': 'Ansicht',
  'reco.viewNewest': 'Neueste zuerst',
  'reco.viewFriends': 'Nach Freund:innen',
  'reco.friendEmpty': 'Keine offenen Empfehlungen von dieser Person',
  'reco.showEveryone': 'Alle Empfehlungen zeigen',
  'reco.allFrom':
    '{count} Empfehlung von {name} ansehen|Alle {count} Empfehlungen von {name} ansehen',
  'reco.tabs': 'Für dich',
  'reco.tabSuggestions': 'Vorschläge',
  'reco.empty': 'Noch keine Empfehlungen',
  'reco.emptyText':
    'Wenn dir Freund:innen beim Teilen einen Film oder eine Serie als Empfehlung vorschlagen, landet er hier.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} und {count} weitere Freund:in haben den Titel auf der Liste|{name} und {count} weitere Freund:innen haben den Titel auf der Liste',
  'social.together': 'Zusammen schauen mit {names}',
  'social.togetherMatch': '{names} plant den Titel auch – passt für einen gemeinsamen Abend!',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'reco.title': 'Recommended by friends',
  'reco.intro':
    'Titles friends suggested to you when sharing – filter them by friend. Finished ones disappear by themselves.',
  'reco.login': 'Sign in to see what your friends recommend.',
  'reco.all': 'View {count}|View all {count}',
  'reco.from': 'Recommended by {name}',
  'reco.fromMany':
    'Recommended by {name} and {count} other person|Recommended by {name} and {count} other people',
  'reco.done': 'Done',
  'reco.doneHint': 'Remove from this list – the title stays in your library if it is there.',
  'reco.dismissed': 'Recommendation done',
  'reco.remove': 'Remove',
  'reco.removeHint': 'Remove only the recommendation from {name}',
  'reco.removed': 'Recommendation removed',
  'reco.clear': 'Remove all',
  'reco.clearConfirm':
    'Remove all recommendations from {name}? The titles stay in your library if they are there.',
  'reco.cleared': 'Recommendations from {name} removed',
  'reco.friendCount': '{count} title|{count} titles',
  'reco.byFriend': 'Filter by friend',
  'reco.everyone': 'Everyone',
  'reco.viewLabel': 'View',
  'reco.viewNewest': 'Newest first',
  'reco.viewFriends': 'By friend',
  'reco.friendEmpty': 'No open recommendations from this person',
  'reco.showEveryone': 'Show all recommendations',
  'reco.allFrom': 'View {count} recommendation from {name}|View all {count} from {name}',
  'reco.tabs': 'For you',
  'reco.tabSuggestions': 'Suggestions',
  'reco.empty': 'No recommendations yet',
  'reco.emptyText':
    'When friends share a film or series with you as a recommendation, it shows up here.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} and {count} other friend have this title on their list|{name} and {count} other friends have this title on their list',
  'social.together': 'Watch together with {names}',
  'social.togetherMatch': '{names} plans this title too – perfect for a night together!',
};
const fr: Messages = {
  'reco.title': 'Recommandé par des ami·es',
  'reco.intro':
    'Les titres que tes ami·es t’ont proposés en partageant – filtrables par ami·e. Ceux que tu as terminés disparaissent d’eux-mêmes.',
  'reco.login': 'Connecte-toi pour voir ce que tes ami·es te recommandent.',
  'reco.all': 'Voir {count}|Voir les {count}',
  'reco.from': 'Recommandé par {name}',
  'reco.fromMany':
    'Recommandé par {name} et {count} autre personne|Recommandé par {name} et {count} autres personnes',
  'reco.done': 'Fait',
  'reco.doneHint': 'Retirer de cette liste – le titre reste dans ta bibliothèque s’il y est.',
  'reco.dismissed': 'Recommandation traitée',
  'reco.remove': 'Retirer',
  'reco.removeHint': 'Retirer seulement la recommandation de {name}',
  'reco.removed': 'Recommandation retirée',
  'reco.clear': 'Tout retirer',
  'reco.clearConfirm':
    'Retirer toutes les recommandations de {name} ? Les titres restent dans ta bibliothèque s’ils y sont.',
  'reco.cleared': 'Recommandations de {name} retirées',
  'reco.friendCount': '{count} titre|{count} titres',
  'reco.byFriend': 'Filtrer par ami·e',
  'reco.everyone': 'Tout le monde',
  'reco.viewLabel': 'Affichage',
  'reco.viewNewest': 'Plus récentes',
  'reco.viewFriends': 'Par ami·e',
  'reco.friendEmpty': 'Aucune recommandation ouverte de cette personne',
  'reco.showEveryone': 'Afficher toutes les recommandations',
  'reco.allFrom': 'Voir {count} recommandation de {name}|Voir les {count} de {name}',
  'reco.tabs': 'Pour toi',
  'reco.tabSuggestions': 'Suggestions',
  'reco.empty': 'Pas encore de recommandations',
  'reco.emptyText':
    'Quand des ami·es te partagent un film ou une série comme recommandation, il apparaît ici.',
  'social.friendHas': '{name} : {status}',
  'social.friendsHave':
    '{name} et {count} autre ami·e ont ce titre dans leur liste|{name} et {count} autres ami·es ont ce titre dans leur liste',
  'social.together': 'Regarder avec {names}',
  'social.togetherMatch': '{names} prévoit aussi ce titre – parfait pour une soirée ensemble !',
};
const es: Messages = {
  'reco.title': 'Recomendado por amigos',
  'reco.intro':
    'Títulos que tus amigos te propusieron al compartir, filtrables por amigo. Los terminados desaparecen solos.',
  'reco.login': 'Inicia sesión para ver lo que te recomiendan tus amigos.',
  'reco.all': 'Ver {count}|Ver los {count}',
  'reco.from': 'Recomendado por {name}',
  'reco.fromMany':
    'Recomendado por {name} y {count} persona más|Recomendado por {name} y {count} personas más',
  'reco.done': 'Hecho',
  'reco.doneHint': 'Quitar de esta lista: el título sigue en tu biblioteca si está allí.',
  'reco.dismissed': 'Recomendación hecha',
  'reco.remove': 'Quitar',
  'reco.removeHint': 'Quitar solo la recomendación de {name}',
  'reco.removed': 'Recomendación quitada',
  'reco.clear': 'Quitar todas',
  'reco.clearConfirm':
    '¿Quitar todas las recomendaciones de {name}? Los títulos siguen en tu biblioteca si están allí.',
  'reco.cleared': 'Recomendaciones de {name} quitadas',
  'reco.friendCount': '{count} título|{count} títulos',
  'reco.byFriend': 'Filtrar por amigo',
  'reco.everyone': 'Todos',
  'reco.viewLabel': 'Vista',
  'reco.viewNewest': 'Más recientes',
  'reco.viewFriends': 'Por amigo',
  'reco.friendEmpty': 'No hay recomendaciones abiertas de esta persona',
  'reco.showEveryone': 'Mostrar todas las recomendaciones',
  'reco.allFrom': 'Ver {count} recomendación de {name}|Ver las {count} de {name}',
  'reco.tabs': 'Para ti',
  'reco.tabSuggestions': 'Sugerencias',
  'reco.empty': 'Aún no hay recomendaciones',
  'reco.emptyText':
    'Cuando tus amigos te compartan una película o serie como recomendación, aparecerá aquí.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} y {count} amigo más tienen este título en su lista|{name} y {count} amigos más tienen este título en su lista',
  'social.together': 'Ver junto con {names}',
  'social.togetherMatch': '{names} también planea este título: ¡perfecto para una noche juntos!',
};
const it: Messages = {
  'reco.title': 'Consigliati dagli amici',
  'reco.intro':
    'Titoli che gli amici ti hanno proposto condividendo, filtrabili per amico. Quelli completati spariscono da soli.',
  'reco.login': 'Accedi per vedere cosa ti consigliano gli amici.',
  'reco.all': 'Vedi {count}|Vedi tutti i {count}',
  'reco.from': 'Consigliato da {name}',
  'reco.fromMany':
    'Consigliato da {name} e da {count} altra persona|Consigliato da {name} e da altre {count} persone',
  'reco.done': 'Fatto',
  'reco.doneHint': 'Togli da questa lista: il titolo resta nella tua libreria se c’è.',
  'reco.dismissed': 'Consiglio completato',
  'reco.remove': 'Rimuovi',
  'reco.removeHint': 'Rimuovi solo il consiglio di {name}',
  'reco.removed': 'Consiglio rimosso',
  'reco.clear': 'Rimuovi tutti',
  'reco.clearConfirm':
    'Rimuovere tutti i consigli di {name}? I titoli restano nella tua libreria se ci sono.',
  'reco.cleared': 'Consigli di {name} rimossi',
  'reco.friendCount': '{count} titolo|{count} titoli',
  'reco.byFriend': 'Filtra per amico',
  'reco.everyone': 'Tutti',
  'reco.viewLabel': 'Vista',
  'reco.viewNewest': 'Più recenti',
  'reco.viewFriends': 'Per amico',
  'reco.friendEmpty': 'Nessun consiglio aperto da questa persona',
  'reco.showEveryone': 'Mostra tutti i consigli',
  'reco.allFrom': 'Vedi {count} consiglio di {name}|Vedi tutti i {count} di {name}',
  'reco.tabs': 'Per te',
  'reco.tabSuggestions': 'Suggerimenti',
  'reco.empty': 'Ancora nessun consiglio',
  'reco.emptyText':
    'Quando gli amici ti condividono un film o una serie come consiglio, compare qui.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} e {count} altro amico hanno questo titolo in lista|{name} e altri {count} amici hanno questo titolo in lista',
  'social.together': 'Guardare insieme a {names}',
  'social.togetherMatch': 'Anche {names} pianifica questo titolo: perfetto per una serata insieme!',
};
export const recoMessages = { de, en, fr, es, it };
