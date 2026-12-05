/** Recommendations from friends and friends on title pages. */
const de = {
  'reco.title': 'Von Freund:innen empfohlen',
  'reco.intro':
    'Titel, die dir Freund:innen geschickt haben. Abgeschlossene verschwinden von selbst.',
  'reco.login': 'Melde dich an, um zu sehen, was dir Freund:innen empfehlen.',
  'reco.all': '{count} ansehen|Alle {count} ansehen',
  'reco.from': 'Empfohlen von {name}',
  'reco.fromMany':
    'Empfohlen von {name} und {count} weiteren Person|Empfohlen von {name} und {count} weiteren Personen',
  'reco.done': 'Erledigt',
  'reco.doneHint':
    'Aus der Liste nehmen – der Titel bleibt in deiner Bibliothek, falls er dort ist.',
  'reco.dismissed': 'Empfehlung erledigt',
  'reco.empty': 'Noch keine Empfehlungen',
  'reco.emptyText':
    'Wenn dir Freund:innen über „Teilen“ einen Film oder eine Serie schicken, landet er hier.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} und {count} weitere Freund:in haben den Titel auf der Liste|{name} und {count} weitere Freund:innen haben den Titel auf der Liste',
  'social.together': 'Zusammen schauen mit {names}',
  'social.togetherMatch': '{names} plant den Titel auch – passt für einen gemeinsamen Abend!',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'reco.title': 'Recommended by friends',
  'reco.intro': 'Titles friends sent you. Finished ones disappear by themselves.',
  'reco.login': 'Sign in to see what your friends recommend.',
  'reco.all': 'View {count}|View all {count}',
  'reco.from': 'Recommended by {name}',
  'reco.fromMany':
    'Recommended by {name} and {count} other person|Recommended by {name} and {count} other people',
  'reco.done': 'Done',
  'reco.doneHint': 'Remove from this list – the title stays in your library if it is there.',
  'reco.dismissed': 'Recommendation done',
  'reco.empty': 'No recommendations yet',
  'reco.emptyText': 'When friends send you a film or series via “Share”, it shows up here.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} and {count} other friend have this title on their list|{name} and {count} other friends have this title on their list',
  'social.together': 'Watch together with {names}',
  'social.togetherMatch': '{names} plans this title too – perfect for a night together!',
};
const fr: Messages = {
  'reco.title': 'Recommandé par des ami·es',
  'reco.intro':
    'Les titres que tes ami·es t’ont envoyés. Ceux que tu as terminés disparaissent d’eux-mêmes.',
  'reco.login': 'Connecte-toi pour voir ce que tes ami·es te recommandent.',
  'reco.all': 'Voir {count}|Voir les {count}',
  'reco.from': 'Recommandé par {name}',
  'reco.fromMany':
    'Recommandé par {name} et {count} autre personne|Recommandé par {name} et {count} autres personnes',
  'reco.done': 'Fait',
  'reco.doneHint': 'Retirer de cette liste – le titre reste dans ta bibliothèque s’il y est.',
  'reco.dismissed': 'Recommandation traitée',
  'reco.empty': 'Pas encore de recommandations',
  'reco.emptyText':
    'Quand des ami·es t’envoient un film ou une série via « Partager », il apparaît ici.',
  'social.friendHas': '{name} : {status}',
  'social.friendsHave':
    '{name} et {count} autre ami·e ont ce titre dans leur liste|{name} et {count} autres ami·es ont ce titre dans leur liste',
  'social.together': 'Regarder avec {names}',
  'social.togetherMatch': '{names} prévoit aussi ce titre – parfait pour une soirée ensemble !',
};
const es: Messages = {
  'reco.title': 'Recomendado por amigos',
  'reco.intro': 'Títulos que te enviaron tus amigos. Los terminados desaparecen solos.',
  'reco.login': 'Inicia sesión para ver lo que te recomiendan tus amigos.',
  'reco.all': 'Ver {count}|Ver los {count}',
  'reco.from': 'Recomendado por {name}',
  'reco.fromMany':
    'Recomendado por {name} y {count} persona más|Recomendado por {name} y {count} personas más',
  'reco.done': 'Hecho',
  'reco.doneHint': 'Quitar de esta lista: el título sigue en tu biblioteca si está allí.',
  'reco.dismissed': 'Recomendación hecha',
  'reco.empty': 'Aún no hay recomendaciones',
  'reco.emptyText':
    'Cuando tus amigos te envíen una película o serie con «Compartir», aparecerá aquí.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} y {count} amigo más tienen este título en su lista|{name} y {count} amigos más tienen este título en su lista',
  'social.together': 'Ver junto con {names}',
  'social.togetherMatch': '{names} también planea este título: ¡perfecto para una noche juntos!',
};
const it: Messages = {
  'reco.title': 'Consigliati dagli amici',
  'reco.intro': 'Titoli che ti hanno inviato gli amici. Quelli completati spariscono da soli.',
  'reco.login': 'Accedi per vedere cosa ti consigliano gli amici.',
  'reco.all': 'Vedi {count}|Vedi tutti i {count}',
  'reco.from': 'Consigliato da {name}',
  'reco.fromMany':
    'Consigliato da {name} e da {count} altra persona|Consigliato da {name} e da altre {count} persone',
  'reco.done': 'Fatto',
  'reco.doneHint': 'Togli da questa lista: il titolo resta nella tua libreria se c’è.',
  'reco.dismissed': 'Consiglio completato',
  'reco.empty': 'Ancora nessun consiglio',
  'reco.emptyText': 'Quando gli amici ti inviano un film o una serie con «Condividi», compare qui.',
  'social.friendHas': '{name}: {status}',
  'social.friendsHave':
    '{name} e {count} altro amico hanno questo titolo in lista|{name} e altri {count} amici hanno questo titolo in lista',
  'social.together': 'Guardare insieme a {names}',
  'social.togetherMatch': 'Anche {names} pianifica questo titolo: perfetto per una serata insieme!',
};
export const recoMessages = { de, en, fr, es, it };
