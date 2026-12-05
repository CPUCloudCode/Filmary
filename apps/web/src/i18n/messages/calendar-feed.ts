const de = {
  'feed.button': 'Kalender abonnieren',
  'feed.intro':
    'Deine kommenden Folgen und Filmstarts in Google Kalender, Apple Kalender oder Outlook – automatisch aktuell.',
  'feed.movies': 'Kino- und Digitalstarts meiner Filme einbeziehen',
  'feed.create': 'Persönlichen Link erstellen',
  'feed.rotate': 'Neuen Link erstellen',
  'feed.rotateHint': 'Der bisherige Link funktioniert danach sofort nicht mehr.',
  'feed.revoke': 'Abo beenden',
  'feed.revoked': 'Kalenderlink widerrufen',
  'feed.created': 'Kalenderlink erstellt',
  'feed.copy': 'Link kopieren',
  'feed.copied': 'Link kopiert',
  'feed.open': 'In Kalender-App öffnen',
  'feed.once':
    'Aus Sicherheitsgründen zeigen wir den Link nur jetzt. Füge ihn direkt in deiner Kalender-App hinzu.',
  'feed.secret':
    'Wer den Link kennt, sieht deine kommenden Folgen und Filmstarts – sonst nichts. Du kannst ihn jederzeit widerrufen.',
  'feed.active': 'Aktiv seit {date}',
  'feed.lastUsed': 'Zuletzt abgerufen {when}',
  'feed.never': 'Noch nicht abgerufen',
  'feed.lost': 'Link verloren? Erstelle einfach einen neuen.',
  'feed.withMovies': 'Serien und Filme',
  'feed.withoutMovies': 'Nur Serien',
  'feed.details':
    'Enthält Folgen deiner Serien auf „Schaue ich“, „Geplant“ und „Pausiert“ (30 Tage zurück bis 6 Monate voraus). Genaue Uhrzeiten nur, wenn TVmaze sie kennt, sonst ganztägig. Kalender-Apps aktualisieren Abos meist alle paar Stunden.',
  'feed.urlLabel': 'Dein Kalenderlink',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'feed.button': 'Subscribe to calendar',
  'feed.intro':
    'Your upcoming episodes and film releases in Google Calendar, Apple Calendar or Outlook – always up to date.',
  'feed.movies': 'Include cinema and digital releases of my films',
  'feed.create': 'Create personal link',
  'feed.rotate': 'Create new link',
  'feed.rotateHint': 'The previous link stops working immediately.',
  'feed.revoke': 'End subscription',
  'feed.revoked': 'Calendar link revoked',
  'feed.created': 'Calendar link created',
  'feed.copy': 'Copy link',
  'feed.copied': 'Link copied',
  'feed.open': 'Open in calendar app',
  'feed.once': 'For security, we only show the link now. Add it to your calendar app right away.',
  'feed.secret':
    'Anyone with the link can see your upcoming episodes and film releases – nothing else. You can revoke it at any time.',
  'feed.active': 'Active since {date}',
  'feed.lastUsed': 'Last fetched {when}',
  'feed.never': 'Not fetched yet',
  'feed.lost': 'Lost the link? Just create a new one.',
  'feed.withMovies': 'Shows and films',
  'feed.withoutMovies': 'Shows only',
  'feed.details':
    'Contains episodes of your shows marked Watching, Planning and On hold (30 days back to 6 months ahead). Exact times only when TVmaze knows them, otherwise all-day. Calendar apps usually refresh subscriptions every few hours.',
  'feed.urlLabel': 'Your calendar link',
};
const fr: Messages = {
  'feed.button': 'S’abonner au calendrier',
  'feed.intro':
    'Tes prochains épisodes et sorties de films dans Google Agenda, Apple Calendrier ou Outlook – toujours à jour.',
  'feed.movies': 'Inclure les sorties cinéma et numériques de mes films',
  'feed.create': 'Créer un lien personnel',
  'feed.rotate': 'Créer un nouveau lien',
  'feed.rotateHint': 'L’ancien lien cesse aussitôt de fonctionner.',
  'feed.revoke': 'Mettre fin à l’abonnement',
  'feed.revoked': 'Lien du calendrier révoqué',
  'feed.created': 'Lien du calendrier créé',
  'feed.copy': 'Copier le lien',
  'feed.copied': 'Lien copié',
  'feed.open': 'Ouvrir dans l’app calendrier',
  'feed.once':
    'Par sécurité, nous n’affichons le lien que maintenant. Ajoute-le directement à ton calendrier.',
  'feed.secret':
    'Toute personne disposant du lien voit tes prochains épisodes et sorties de films – rien d’autre. Tu peux le révoquer à tout moment.',
  'feed.active': 'Actif depuis le {date}',
  'feed.lastUsed': 'Dernière récupération {when}',
  'feed.never': 'Pas encore récupéré',
  'feed.lost': 'Lien perdu ? Crée simplement un nouveau lien.',
  'feed.withMovies': 'Séries et films',
  'feed.withoutMovies': 'Séries uniquement',
  'feed.details':
    'Contient les épisodes de tes séries « En cours », « À voir » et « En pause » (30 jours en arrière à 6 mois en avant). Heures exactes uniquement si TVmaze les connaît, sinon toute la journée. Les apps calendrier actualisent généralement toutes les quelques heures.',
  'feed.urlLabel': 'Ton lien de calendrier',
};
const es: Messages = {
  'feed.button': 'Suscribirse al calendario',
  'feed.intro':
    'Tus próximos episodios y estrenos en Google Calendar, Apple Calendar u Outlook, siempre actualizados.',
  'feed.movies': 'Incluir estrenos en cines y digitales de mis películas',
  'feed.create': 'Crear enlace personal',
  'feed.rotate': 'Crear nuevo enlace',
  'feed.rotateHint': 'El enlace anterior deja de funcionar de inmediato.',
  'feed.revoke': 'Cancelar suscripción',
  'feed.revoked': 'Enlace del calendario revocado',
  'feed.created': 'Enlace del calendario creado',
  'feed.copy': 'Copiar enlace',
  'feed.copied': 'Enlace copiado',
  'feed.open': 'Abrir en la app de calendario',
  'feed.once':
    'Por seguridad, solo mostramos el enlace ahora. Añádelo directamente a tu app de calendario.',
  'feed.secret':
    'Quien tenga el enlace puede ver tus próximos episodios y estrenos, nada más. Puedes revocarlo en cualquier momento.',
  'feed.active': 'Activo desde el {date}',
  'feed.lastUsed': 'Última consulta {when}',
  'feed.never': 'Aún no consultado',
  'feed.lost': '¿Perdiste el enlace? Crea uno nuevo.',
  'feed.withMovies': 'Series y películas',
  'feed.withoutMovies': 'Solo series',
  'feed.details':
    'Incluye episodios de tus series en «Viendo», «Planeado» y «En pausa» (30 días atrás hasta 6 meses adelante). Horas exactas solo si TVmaze las conoce; si no, todo el día. Las apps de calendario suelen actualizar cada pocas horas.',
  'feed.urlLabel': 'Tu enlace de calendario',
};
const it: Messages = {
  'feed.button': 'Abbonati al calendario',
  'feed.intro':
    'I tuoi prossimi episodi e uscite di film in Google Calendar, Apple Calendar o Outlook, sempre aggiornati.',
  'feed.movies': 'Includi le uscite al cinema e digitali dei miei film',
  'feed.create': 'Crea link personale',
  'feed.rotate': 'Crea nuovo link',
  'feed.rotateHint': 'Il link precedente smette subito di funzionare.',
  'feed.revoke': 'Termina abbonamento',
  'feed.revoked': 'Link del calendario revocato',
  'feed.created': 'Link del calendario creato',
  'feed.copy': 'Copia link',
  'feed.copied': 'Link copiato',
  'feed.open': 'Apri nell’app calendario',
  'feed.once':
    'Per sicurezza mostriamo il link solo ora. Aggiungilo subito alla tua app calendario.',
  'feed.secret':
    'Chi conosce il link vede i tuoi prossimi episodi e uscite di film, nient’altro. Puoi revocarlo in qualsiasi momento.',
  'feed.active': 'Attivo dal {date}',
  'feed.lastUsed': 'Ultimo aggiornamento {when}',
  'feed.never': 'Non ancora scaricato',
  'feed.lost': 'Hai perso il link? Creane uno nuovo.',
  'feed.withMovies': 'Serie e film',
  'feed.withoutMovies': 'Solo serie',
  'feed.details':
    'Contiene gli episodi delle tue serie «In visione», «Da vedere» e «In pausa» (da 30 giorni fa a 6 mesi avanti). Orari esatti solo se TVmaze li conosce, altrimenti tutto il giorno. Le app calendario aggiornano di solito ogni poche ore.',
  'feed.urlLabel': 'Il tuo link del calendario',
};
export const calendarFeedMessages = { de, en, fr, es, it };
