/** Streaming subscriptions shared with friends: setting and "with friends" on title pages. */
const de = {
  'fs.visibility': 'Wer sieht deine Abos?',
  'fs.visFriends': 'Freund:innen',
  'fs.visPrivate': 'Nur ich',
  'fs.visibilityHint':
    'Freund:innen sehen auf Titelseiten, ob sie einen Titel über eines deiner Abos schauen könnten – ohne Preise oder Enddaten.',
  'fs.saved': 'Sichtbarkeit deiner Abos gespeichert',
  'fs.trigger': 'Bei {count} Freund:in|Bei {count} Freund:innen',
  'fs.aria': 'Bei Freund:innen im Abo: {names}',
  'fs.title': 'Bei Freund:innen im Abo',
  'fs.text':
    'Diese Freund:innen können „{title}“ mit einem ihrer Abos schauen – vielleicht ein gemeinsamer Abend bei ihnen?',
  'fs.textShared':
    'Mit „Beide“ markierte Dienste habt ihr beide – ihr könnt also auch gleichzeitig schauen.',
  'fs.sharedHint': '{name}: habt ihr beide',
  'fs.both': 'Beide',
  'fs.note':
    'Nur Freund:innen, die ihre Abos teilen; Angebot laut TMDB/JustWatch im jeweiligen Land.',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'fs.visibility': 'Who sees your subscriptions?',
  'fs.visFriends': 'Friends',
  'fs.visPrivate': 'Only me',
  'fs.visibilityHint':
    'Friends see on title pages whether they could watch a title through one of your subscriptions – without prices or end dates.',
  'fs.saved': 'Subscription visibility saved',
  'fs.trigger': 'With {count} friend|With {count} friends',
  'fs.aria': 'In friends’ subscriptions: {names}',
  'fs.title': 'In friends’ subscriptions',
  'fs.text':
    'These friends can watch “{title}” with one of their subscriptions – maybe a movie night at theirs?',
  'fs.textShared':
    'Services marked “Both” are ones you both have – so you can also watch at the same time.',
  'fs.sharedHint': '{name}: you both have it',
  'fs.both': 'Both',
  'fs.note':
    'Only friends who share their subscriptions; offers per TMDB/JustWatch in their country.',
};
const fr: Messages = {
  'fs.visibility': 'Qui voit tes abonnements ?',
  'fs.visFriends': 'Ami·es',
  'fs.visPrivate': 'Moi seul·e',
  'fs.visibilityHint':
    'Tes ami·es voient sur les pages de titres s’ils pourraient regarder un titre via l’un de tes abonnements – sans prix ni dates de fin.',
  'fs.saved': 'Visibilité de tes abonnements enregistrée',
  'fs.trigger': 'Chez {count} ami·e|Chez {count} ami·es',
  'fs.aria': 'Dans les abonnements d’ami·es : {names}',
  'fs.title': 'Dans les abonnements de tes ami·es',
  'fs.text':
    'Ces ami·es peuvent regarder « {title} » avec l’un de leurs abonnements – une soirée chez eux ?',
  'fs.textShared':
    'Les services marqués « Tous deux » sont ceux que vous avez tous les deux – vous pouvez donc aussi regarder en même temps.',
  'fs.sharedHint': '{name} : vous l’avez tous les deux',
  'fs.both': 'Tous deux',
  'fs.note':
    'Seulement les ami·es qui partagent leurs abonnements ; offres selon TMDB/JustWatch dans leur pays.',
};
const es: Messages = {
  'fs.visibility': '¿Quién ve tus suscripciones?',
  'fs.visFriends': 'Amistades',
  'fs.visPrivate': 'Solo yo',
  'fs.visibilityHint':
    'Tus amistades ven en las páginas de títulos si podrían ver un título con alguna de tus suscripciones, sin precios ni fechas de fin.',
  'fs.saved': 'Visibilidad de tus suscripciones guardada',
  'fs.trigger': 'Con {count} amistad|Con {count} amistades',
  'fs.aria': 'En suscripciones de amistades: {names}',
  'fs.title': 'En suscripciones de tus amistades',
  'fs.text':
    'Estas amistades pueden ver «{title}» con alguna de sus suscripciones: ¿una noche en su casa?',
  'fs.textShared':
    'Los servicios marcados con «Ambos» los tenéis los dos, así que también podéis verlo a la vez.',
  'fs.sharedHint': '{name}: lo tenéis los dos',
  'fs.both': 'Ambos',
  'fs.note':
    'Solo amistades que comparten sus suscripciones; ofertas según TMDB/JustWatch en su país.',
};
const it: Messages = {
  'fs.visibility': 'Chi vede i tuoi abbonamenti?',
  'fs.visFriends': 'Amici',
  'fs.visPrivate': 'Solo io',
  'fs.visibilityHint':
    'Gli amici vedono nelle pagine dei titoli se potrebbero guardare un titolo con uno dei tuoi abbonamenti, senza prezzi né date di fine.',
  'fs.saved': 'Visibilità degli abbonamenti salvata',
  'fs.trigger': 'Da {count} amico|Da {count} amici',
  'fs.aria': 'Negli abbonamenti degli amici: {names}',
  'fs.title': 'Negli abbonamenti dei tuoi amici',
  'fs.text':
    'Questi amici possono guardare «{title}» con uno dei loro abbonamenti: una serata da loro?',
  'fs.textShared':
    'I servizi segnati con «Entrambi» li avete tutti e due, quindi potete anche guardare in contemporanea.',
  'fs.sharedHint': '{name}: lo avete entrambi',
  'fs.both': 'Entrambi',
  'fs.note':
    'Solo amici che condividono i propri abbonamenti; offerte secondo TMDB/JustWatch nel loro paese.',
};
export const friendStreamingMessages = { de, en, fr, es, it };
