import type { Locale, NotificationType } from '@filmary/contracts';

/** Rendered e-mail; the worker only delivers it and never reads personal data itself. */
export interface MailJob {
  recipientId?: string;
  postId?: string;
  commentId?: string;
  /** Personal invitation for someone without an account (job name PARTY_INVITE). */
  inviteeId?: string;
  /** Code mail of a verification request (job name VERIFICATION_CODE). */
  verificationId?: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}
/** Only notifications triggered by a person are e-mailed; system notices stay in the app. */
export type MailType = Exclude<
  NotificationType,
  | 'NOW_STREAMING'
  | 'SEASON_COMPLETE'
  | 'DAILY_EPISODES'
  | 'ACTIVITY_REACTION'
  | 'COMMUNITY_REQUEST'
  | 'COMMUNITY_ACCEPTED'
  | 'SHARED'
  | 'WATCH_PARTY'
  | 'BOOK_PROPOSAL'
  | 'COMMUNITY_BAN'
  | 'WATCH_CIRCLE'
  | 'WATCH_TAG'
  | 'SHARED_LIST'
  | 'VERIFICATION'
>;
type Copy = {
  subject: Record<MailType, string>;
  body: Record<MailType, string>;
  cta: Record<MailType, string>;
  footer: string;
  settings: string;
  /** Stands in for the title of a thread the recipient has not caught up with yet. */
  spoilers: string;
};
const copy: Record<Locale, Copy> = {
  de: {
    subject: {
      FRIEND_REQUEST: '{name} möchte mit dir befreundet sein',
      FRIEND_ACCEPTED: '{name} hat deine Freundschaftsanfrage angenommen',
      FOLLOW: '{name} folgt dir jetzt',
      POST_REPLY: '{name} hat auf deinen Beitrag geantwortet',
      COMMENT_REPLY: '{name} hat auf deinen Kommentar geantwortet',
      MENTION: '{name} hat dich erwähnt',
    },
    body: {
      FRIEND_REQUEST:
        '{name} (@{handle}) hat dir auf Filmary eine Freundschaftsanfrage geschickt. Freunde sehen, was du nur für Freunde freigibst.',
      FRIEND_ACCEPTED:
        '{name} (@{handle}) hat deine Freundschaftsanfrage angenommen. Ihr seid jetzt befreundet.',
      FOLLOW: '{name} (@{handle}) folgt dir jetzt auf Filmary.',
      POST_REPLY:
        '{name} (@{handle}) hat in c/{community} auf deinen Beitrag „{title}“ geantwortet.',
      COMMENT_REPLY:
        '{name} (@{handle}) hat in c/{community} unter „{title}“ auf deinen Kommentar geantwortet.',
      MENTION: '{name} (@{handle}) hat dich in c/{community} unter „{title}“ erwähnt.',
    },
    cta: {
      FRIEND_REQUEST: 'Anfrage ansehen',
      FRIEND_ACCEPTED: 'Profil ansehen',
      FOLLOW: 'Profil ansehen',
      POST_REPLY: 'Antwort lesen',
      COMMENT_REPLY: 'Antwort lesen',
      MENTION: 'Erwähnung ansehen',
    },
    footer: 'Du bekommst diese E-Mail, weil du E-Mail-Benachrichtigungen dafür eingeschaltet hast.',
    settings: 'Benachrichtigungen verwalten',
    spoilers: 'Spoiler bis {code}',
  },
  en: {
    subject: {
      FRIEND_REQUEST: '{name} wants to be friends',
      FRIEND_ACCEPTED: '{name} accepted your friend request',
      FOLLOW: '{name} is now following you',
      POST_REPLY: '{name} replied to your post',
      COMMENT_REPLY: '{name} replied to your comment',
      MENTION: '{name} mentioned you',
    },
    body: {
      FRIEND_REQUEST:
        '{name} (@{handle}) sent you a friend request on Filmary. Friends see what you share with friends only.',
      FRIEND_ACCEPTED: '{name} (@{handle}) accepted your friend request. You are friends now.',
      FOLLOW: '{name} (@{handle}) is now following you on Filmary.',
      POST_REPLY: '{name} (@{handle}) replied to your post “{title}” in c/{community}.',
      COMMENT_REPLY: '{name} (@{handle}) replied to your comment on “{title}” in c/{community}.',
      MENTION: '{name} (@{handle}) mentioned you in “{title}” in c/{community}.',
    },
    cta: {
      FRIEND_REQUEST: 'View request',
      FRIEND_ACCEPTED: 'View profile',
      FOLLOW: 'View profile',
      POST_REPLY: 'Read reply',
      COMMENT_REPLY: 'Read reply',
      MENTION: 'View mention',
    },
    footer: 'You get this e-mail because you switched on e-mail notifications for it.',
    settings: 'Manage notifications',
    spoilers: 'Spoilers up to {code}',
  },
  fr: {
    subject: {
      FRIEND_REQUEST: '{name} souhaite devenir ton ami·e',
      FRIEND_ACCEPTED: '{name} a accepté ta demande d’ami',
      FOLLOW: '{name} te suit maintenant',
      POST_REPLY: '{name} a répondu à ta publication',
      COMMENT_REPLY: '{name} a répondu à ton commentaire',
      MENTION: '{name} t’a mentionné·e',
    },
    body: {
      FRIEND_REQUEST:
        '{name} (@{handle}) t’a envoyé une demande d’ami sur Filmary. Tes amis voient ce que tu partages avec tes amis uniquement.',
      FRIEND_ACCEPTED: '{name} (@{handle}) a accepté ta demande d’ami. Vous êtes maintenant amis.',
      FOLLOW: '{name} (@{handle}) te suit maintenant sur Filmary.',
      POST_REPLY: '{name} (@{handle}) a répondu à ta publication « {title} » dans c/{community}.',
      COMMENT_REPLY:
        '{name} (@{handle}) a répondu à ton commentaire sous « {title} » dans c/{community}.',
      MENTION: '{name} (@{handle}) t’a mentionné·e dans « {title} » sur c/{community}.',
    },
    cta: {
      FRIEND_REQUEST: 'Voir la demande',
      FRIEND_ACCEPTED: 'Voir le profil',
      FOLLOW: 'Voir le profil',
      POST_REPLY: 'Lire la réponse',
      COMMENT_REPLY: 'Lire la réponse',
      MENTION: 'Voir la mention',
    },
    footer: 'Tu reçois cet e-mail parce que tu as activé les notifications par e-mail.',
    settings: 'Gérer les notifications',
    spoilers: 'Spoilers jusqu’à {code}',
  },
  es: {
    subject: {
      FRIEND_REQUEST: '{name} quiere ser tu amigo',
      FRIEND_ACCEPTED: '{name} aceptó tu solicitud de amistad',
      FOLLOW: '{name} ahora te sigue',
      POST_REPLY: '{name} respondió a tu publicación',
      COMMENT_REPLY: '{name} respondió a tu comentario',
      MENTION: '{name} te ha mencionado',
    },
    body: {
      FRIEND_REQUEST:
        '{name} (@{handle}) te ha enviado una solicitud de amistad en Filmary. Tus amigos ven lo que compartes solo con amigos.',
      FRIEND_ACCEPTED: '{name} (@{handle}) aceptó tu solicitud de amistad. Ahora sois amigos.',
      FOLLOW: '{name} (@{handle}) ahora te sigue en Filmary.',
      POST_REPLY: '{name} (@{handle}) respondió a tu publicación «{title}» en c/{community}.',
      COMMENT_REPLY: '{name} (@{handle}) respondió a tu comentario en «{title}» en c/{community}.',
      MENTION: '{name} (@{handle}) te ha mencionado en «{title}» en c/{community}.',
    },
    cta: {
      FRIEND_REQUEST: 'Ver solicitud',
      FRIEND_ACCEPTED: 'Ver perfil',
      FOLLOW: 'Ver perfil',
      POST_REPLY: 'Leer respuesta',
      COMMENT_REPLY: 'Leer respuesta',
      MENTION: 'Ver mención',
    },
    footer: 'Recibes este correo porque activaste las notificaciones por correo para ello.',
    settings: 'Gestionar notificaciones',
    spoilers: 'Spoilers hasta {code}',
  },
  it: {
    subject: {
      FRIEND_REQUEST: '{name} vuole diventare tuo amico',
      FRIEND_ACCEPTED: '{name} ha accettato la tua richiesta di amicizia',
      FOLLOW: '{name} ora ti segue',
      POST_REPLY: '{name} ha risposto al tuo post',
      COMMENT_REPLY: '{name} ha risposto al tuo commento',
      MENTION: '{name} ti ha menzionato',
    },
    body: {
      FRIEND_REQUEST:
        '{name} (@{handle}) ti ha inviato una richiesta di amicizia su Filmary. Gli amici vedono ciò che condividi solo con gli amici.',
      FRIEND_ACCEPTED:
        '{name} (@{handle}) ha accettato la tua richiesta di amicizia. Ora siete amici.',
      FOLLOW: '{name} (@{handle}) ora ti segue su Filmary.',
      POST_REPLY: '{name} (@{handle}) ha risposto al tuo post «{title}» in c/{community}.',
      COMMENT_REPLY:
        '{name} (@{handle}) ha risposto al tuo commento sotto «{title}» in c/{community}.',
      MENTION: '{name} (@{handle}) ti ha menzionato in «{title}» su c/{community}.',
    },
    cta: {
      FRIEND_REQUEST: 'Vedi richiesta',
      FRIEND_ACCEPTED: 'Vedi profilo',
      FOLLOW: 'Vedi profilo',
      POST_REPLY: 'Leggi la risposta',
      COMMENT_REPLY: 'Leggi la risposta',
      MENTION: 'Vedi menzione',
    },
    footer: 'Ricevi questa e-mail perché hai attivato le notifiche via e-mail.',
    settings: 'Gestisci notifiche',
    spoilers: 'Spoiler fino a {code}',
  },
};

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );
/** Display names are user input: no line breaks or control characters, bounded length. */
// eslint-disable-next-line no-control-regex
const unsafeText = /[\u0000-\u001f\u007f\u2028\u2029]+/g;
export const plainName = (value: string) =>
  value.replace(unsafeText, ' ').trim().slice(0, 60) || '?';

export function renderMail(input: {
  to: string;
  locale: Locale;
  type: MailType;
  actor: { displayName: string; username: string };
  origin: string;
  /** Community replies: the thread the reply belongs to. */
  thread?: {
    postId: string;
    commentId: string | null;
    title: string;
    community: string;
    /** Episode code (S02E04) when the thread is withheld for the recipient; title unused then. */
    withheld?: string;
  };
}): MailJob {
  const text = copy[input.locale] ?? copy.de;
  const name = plainName(input.actor.displayName);
  const thread = input.thread;
  const fill = (template: string) =>
    template
      .replaceAll('{name}', name)
      .replaceAll('{handle}', input.actor.username)
      .replaceAll(
        '{title}',
        thread?.withheld
          ? text.spoilers.replace('{code}', thread.withheld)
          : thread
            ? plainName(thread.title).slice(0, 80)
            : '',
      )
      .replaceAll('{community}', thread?.community ?? '');
  const link = thread
    ? input.origin +
      '/community/c/' +
      thread.community +
      '/' +
      thread.postId +
      (thread.commentId ? '?comment=' + thread.commentId : '')
    : input.type === 'FRIEND_REQUEST'
      ? input.origin + '/notifications'
      : input.origin + '/u/' + input.actor.username;
  const settings = input.origin + '/settings?section=notifications';
  const subject = fill(text.subject[input.type]);
  const body = fill(text.body[input.type]);
  return {
    to: input.to,
    subject,
    text: [
      body,
      '',
      text.cta[input.type] + ': ' + link,
      '',
      '—',
      text.footer,
      text.settings + ': ' + settings,
    ].join('\n'),
    html: `<!doctype html><html lang="${input.locale}"><body style="margin:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#15161b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px">
<tr><td style="font-size:20px;font-weight:800;letter-spacing:-0.02em">filmary<span style="color:#6e5bf0">.</span></td></tr>
<tr><td style="padding-top:18px;font-size:17px;font-weight:700">${escapeHtml(subject)}</td></tr>
<tr><td style="padding-top:8px;font-size:15px;line-height:1.55;color:#3d3f4a">${escapeHtml(body)}</td></tr>
<tr><td style="padding-top:22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#6e5bf0;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px">${escapeHtml(text.cta[input.type])}</a></td></tr>
<tr><td style="padding-top:26px;font-size:12.5px;line-height:1.5;color:#6b6e7b">${escapeHtml(text.footer)} <a href="${escapeHtml(settings)}" style="color:#5a46e0">${escapeHtml(text.settings)}</a></td></tr>
</table></td></tr></table></body></html>`,
  };
}

/** Shows where mails go without exposing the full address: "le***@gmail.com". */
export function maskEmail(email: string | null) {
  if (!email) return null;
  const [local = '', domain = ''] = email.split('@');
  return local.slice(0, Math.min(2, local.length)) + '***@' + domain;
}

type InviteCopy = {
  subject: string;
  body: string;
  cinema: string;
  undated: string;
  poll: string;
  cta: string;
  footer: string;
};
const inviteCopy: Record<Locale, InviteCopy> = {
  de: {
    subject: '{name} lädt dich ein: {title}',
    body: '{name} möchte „{title}“ mit dir schauen. {when}',
    cinema: '{name} möchte mit dir „{title}“ im Kino schauen. {when}',
    undated: 'Ein Termin steht noch nicht fest.',
    poll: 'Stimm ab, welche Termine dir passen.',
    cta: 'Einladung ansehen und antworten',
    footer:
      '{name} hat dir diese Einladung über Filmary geschickt. Du brauchst kein Konto; Filmary speichert deine Adresse nicht.',
  },
  en: {
    subject: '{name} invited you: {title}',
    body: '{name} would like to watch “{title}” with you. {when}',
    cinema: '{name} would like to see “{title}” at the cinema with you. {when}',
    undated: 'There is no date yet.',
    poll: 'Vote for the dates that suit you.',
    cta: 'View invitation and reply',
    footer:
      '{name} sent you this invitation via Filmary. You do not need an account; Filmary does not store your address.',
  },
  fr: {
    subject: '{name} t’invite : {title}',
    body: '{name} aimerait regarder « {title} » avec toi. {when}',
    cinema: '{name} aimerait voir « {title} » au cinéma avec toi. {when}',
    undated: 'Aucune date n’est encore fixée.',
    poll: 'Indique les dates qui te conviennent.',
    cta: 'Voir l’invitation et répondre',
    footer:
      '{name} t’a envoyé cette invitation via Filmary. Aucun compte n’est nécessaire ; Filmary ne conserve pas ton adresse.',
  },
  es: {
    subject: '{name} te invita: {title}',
    body: '{name} quiere ver «{title}» contigo. {when}',
    cinema: '{name} quiere ver «{title}» en el cine contigo. {when}',
    undated: 'Todavía no hay fecha.',
    poll: 'Vota las fechas que te vienen bien.',
    cta: 'Ver invitación y responder',
    footer:
      '{name} te envió esta invitación a través de Filmary. No necesitas cuenta; Filmary no guarda tu dirección.',
  },
  it: {
    subject: '{name} ti invita: {title}',
    body: '{name} vorrebbe guardare «{title}» con te. {when}',
    cinema: '{name} vorrebbe vedere «{title}» al cinema con te. {when}',
    undated: 'La data non è ancora fissata.',
    poll: 'Vota le date che ti vanno bene.',
    cta: 'Vedi l’invito e rispondi',
    footer:
      '{name} ti ha inviato questo invito tramite Filmary. Non serve un account; Filmary non salva il tuo indirizzo.',
  },
};

/**
 * Personal invitation for someone without an account. Only the host's name, the title and the
 * date go into it (no free text of the host), so the form cannot be used to send arbitrary mail.
 */
export function renderPartyInviteMail(input: {
  to: string;
  locale: Locale;
  host: string;
  title: string;
  cinema: boolean;
  /** Formatted date and time, or null for no date / a poll. */
  when: string | null;
  poll: boolean;
  link: string;
}): MailJob {
  const text = inviteCopy[input.locale] ?? inviteCopy.de;
  const name = plainName(input.host);
  const title = plainName(input.title).slice(0, 80);
  const when = input.when ?? (input.poll ? text.poll : text.undated);
  const fill = (template: string) =>
    template.replaceAll('{name}', name).replaceAll('{title}', title).replaceAll('{when}', when);
  const subject = fill(text.subject);
  const body = fill(input.cinema ? text.cinema : text.body).trim();
  const footer = fill(text.footer);
  return {
    to: input.to,
    subject,
    text: [body, '', text.cta + ': ' + input.link, '', '—', footer].join('\n'),
    html: `<!doctype html><html lang="${input.locale}"><body style="margin:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#15161b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px">
<tr><td style="font-size:20px;font-weight:800;letter-spacing:-0.02em">filmary<span style="color:#6e5bf0">.</span></td></tr>
<tr><td style="padding-top:18px;font-size:17px;font-weight:700">${escapeHtml(subject)}</td></tr>
<tr><td style="padding-top:8px;font-size:15px;line-height:1.55;color:#3d3f4a">${escapeHtml(body)}</td></tr>
<tr><td style="padding-top:22px"><a href="${escapeHtml(input.link)}" style="display:inline-block;background:#6e5bf0;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px">${escapeHtml(text.cta)}</a></td></tr>
<tr><td style="padding-top:26px;font-size:12.5px;line-height:1.5;color:#6b6e7b">${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`,
  };
}

export type GuestMailKind = 'CONFIRM' | 'CHANGED' | 'CANCELLED' | 'REMINDER';
type GuestCopy = {
  subject: Record<GuestMailKind, string>;
  body: Record<GuestMailKind, string>;
  cta: Record<GuestMailKind, string>;
  undated: string;
  poll: string;
  footer: string;
  confirmFooter: string;
  stop: string;
};
const guestCopy: Record<Locale, GuestCopy> = {
  de: {
    subject: {
      CONFIRM: 'Bitte bestätige: E-Mails zu „{title}“',
      CHANGED: 'Neuer Stand: {title}',
      CANCELLED: 'Abgesagt: {title}',
      REMINDER: 'In einer Stunde: {title}',
    },
    body: {
      CONFIRM:
        'Du möchtest Erinnerungen und Änderungen zur Einladung von {name} („{title}“) per E-Mail bekommen. Bestätige das bitte. Wenn du das nicht warst, ignoriere diese Mail; dann kommt nichts weiter.',
      CHANGED: '{name} hat die Einladung zu „{title}“ geändert. {when}',
      CANCELLED: '{name} hat „{title}“ abgesagt.',
      REMINDER: 'Gleich geht’s los: „{title}“ mit {name}. {when}',
    },
    cta: {
      CONFIRM: 'E-Mails bestätigen',
      CHANGED: 'Einladung ansehen',
      CANCELLED: 'Einladung ansehen',
      REMINDER: 'Einladung ansehen',
    },
    undated: 'Ein Termin steht noch nicht fest.',
    poll: 'In der Umfrage gibt es neue Termine.',
    footer:
      'Du bekommst diese Mail, weil du bei der Einladung um E-Mails gebeten hast. Filmary löscht deine Adresse einen Tag nach dem Abend.',
    confirmFooter:
      'Filmary nutzt die Adresse nur für diese Einladung und löscht sie einen Tag nach dem Abend.',
    stop: 'Keine E-Mails mehr',
  },
  en: {
    subject: {
      CONFIRM: 'Please confirm: e-mails about “{title}”',
      CHANGED: 'Update: {title}',
      CANCELLED: 'Called off: {title}',
      REMINDER: 'In one hour: {title}',
    },
    body: {
      CONFIRM:
        'You asked for reminders and changes to {name}’s invitation (“{title}”) by e-mail. Please confirm. If that wasn’t you, ignore this mail and nothing else will follow.',
      CHANGED: '{name} changed the invitation to “{title}”. {when}',
      CANCELLED: '{name} called off “{title}”.',
      REMINDER: 'Starting soon: “{title}” with {name}. {when}',
    },
    cta: {
      CONFIRM: 'Confirm e-mails',
      CHANGED: 'View invitation',
      CANCELLED: 'View invitation',
      REMINDER: 'View invitation',
    },
    undated: 'There is no date yet.',
    poll: 'The poll has new dates.',
    footer:
      'You get this mail because you asked for e-mails about this invitation. Filmary deletes your address one day after the night.',
    confirmFooter:
      'Filmary only uses the address for this invitation and deletes it one day after the night.',
    stop: 'No more e-mails',
  },
  fr: {
    subject: {
      CONFIRM: 'Merci de confirmer : e-mails pour « {title} »',
      CHANGED: 'Du nouveau : {title}',
      CANCELLED: 'Annulé : {title}',
      REMINDER: 'Dans une heure : {title}',
    },
    body: {
      CONFIRM:
        'Tu as demandé à recevoir par e-mail les rappels et changements de l’invitation de {name} (« {title} »). Merci de confirmer. Si ce n’était pas toi, ignore ce message : tu ne recevras rien d’autre.',
      CHANGED: '{name} a modifié l’invitation pour « {title} ». {when}',
      CANCELLED: '{name} a annulé « {title} ».',
      REMINDER: 'Ça commence bientôt : « {title} » avec {name}. {when}',
    },
    cta: {
      CONFIRM: 'Confirmer les e-mails',
      CHANGED: 'Voir l’invitation',
      CANCELLED: 'Voir l’invitation',
      REMINDER: 'Voir l’invitation',
    },
    undated: 'Aucune date n’est encore fixée.',
    poll: 'Le sondage a de nouvelles dates.',
    footer:
      'Tu reçois ce message parce que tu as demandé des e-mails pour cette invitation. Filmary supprime ton adresse un jour après la soirée.',
    confirmFooter:
      'Filmary n’utilise l’adresse que pour cette invitation et la supprime un jour après la soirée.',
    stop: 'Ne plus recevoir d’e-mails',
  },
  es: {
    subject: {
      CONFIRM: 'Confirma: correos sobre «{title}»',
      CHANGED: 'Novedades: {title}',
      CANCELLED: 'Cancelado: {title}',
      REMINDER: 'Dentro de una hora: {title}',
    },
    body: {
      CONFIRM:
        'Pediste recibir por correo recordatorios y cambios de la invitación de {name} («{title}»). Confírmalo, por favor. Si no fuiste tú, ignora este correo y no recibirás nada más.',
      CHANGED: '{name} cambió la invitación a «{title}». {when}',
      CANCELLED: '{name} canceló «{title}».',
      REMINDER: 'Empieza pronto: «{title}» con {name}. {when}',
    },
    cta: {
      CONFIRM: 'Confirmar correos',
      CHANGED: 'Ver invitación',
      CANCELLED: 'Ver invitación',
      REMINDER: 'Ver invitación',
    },
    undated: 'Todavía no hay fecha.',
    poll: 'La encuesta tiene fechas nuevas.',
    footer:
      'Recibes este correo porque pediste correos sobre esta invitación. Filmary borra tu dirección un día después de la noche.',
    confirmFooter:
      'Filmary solo usa la dirección para esta invitación y la borra un día después de la noche.',
    stop: 'No quiero más correos',
  },
  it: {
    subject: {
      CONFIRM: 'Conferma: e-mail per «{title}»',
      CHANGED: 'Novità: {title}',
      CANCELLED: 'Annullato: {title}',
      REMINDER: 'Tra un’ora: {title}',
    },
    body: {
      CONFIRM:
        'Hai chiesto di ricevere via e-mail promemoria e modifiche dell’invito di {name} («{title}»). Conferma, per favore. Se la richiesta non è partita da te, ignora questa e-mail: non riceverai altro.',
      CHANGED: '{name} ha modificato l’invito per «{title}». {when}',
      CANCELLED: '{name} ha annullato «{title}».',
      REMINDER: 'Si comincia a breve: «{title}» con {name}. {when}',
    },
    cta: {
      CONFIRM: 'Conferma le e-mail',
      CHANGED: 'Vedi l’invito',
      CANCELLED: 'Vedi l’invito',
      REMINDER: 'Vedi l’invito',
    },
    undated: 'Non c’è ancora una data.',
    poll: 'Il sondaggio ha nuove date.',
    footer:
      'Ricevi questa e-mail perché hai chiesto e-mail per questo invito. Filmary cancella il tuo indirizzo un giorno dopo la serata.',
    confirmFooter:
      'Filmary usa l’indirizzo solo per questo invito e lo cancella un giorno dopo la serata.',
    stop: 'Non voglio più e-mail',
  },
};

/**
 * Mails a link guest asked for: the confirmation of the address, then changes, a cancellation
 * and a reminder an hour before. The confirmation goes to an address someone typed in, so it
 * carries only the host's name and the title; the later ones add date and place.
 */
export function renderPartyGuestMail(input: {
  to: string;
  locale: Locale;
  kind: GuestMailKind;
  host: string;
  title: string;
  /** Formatted date and time (with place), or null for no date. */
  when: string | null;
  poll: boolean;
  /** Confirmation link (CONFIRM) or the guest's invitation. */
  link: string;
  /** Unsubscribe page; unused for the confirmation. */
  stop: string;
}): MailJob {
  const text = guestCopy[input.locale] ?? guestCopy.de;
  const name = plainName(input.host);
  const title = plainName(input.title).slice(0, 80);
  const when = input.when ?? (input.poll ? text.poll : text.undated);
  const fill = (template: string) =>
    template.replaceAll('{name}', name).replaceAll('{title}', title).replaceAll('{when}', when);
  const subject = fill(text.subject[input.kind]);
  const body = fill(text.body[input.kind]).trim();
  const confirm = input.kind === 'CONFIRM';
  const footer = confirm ? text.confirmFooter : text.footer;
  const stopLine = confirm
    ? ''
    : ` <a href="${escapeHtml(input.stop)}" style="color:#5a46e0">${escapeHtml(text.stop)}</a>`;
  return {
    to: input.to,
    subject,
    text: [
      body,
      '',
      text.cta[input.kind] + ': ' + input.link,
      '',
      '—',
      footer,
      ...(confirm ? [] : [text.stop + ': ' + input.stop]),
    ].join('\n'),
    html: `<!doctype html><html lang="${input.locale}"><body style="margin:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#15161b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px">
<tr><td style="font-size:20px;font-weight:800;letter-spacing:-0.02em">filmary<span style="color:#6e5bf0">.</span></td></tr>
<tr><td style="padding-top:18px;font-size:17px;font-weight:700">${escapeHtml(subject)}</td></tr>
<tr><td style="padding-top:8px;font-size:15px;line-height:1.55;color:#3d3f4a">${escapeHtml(body)}</td></tr>
<tr><td style="padding-top:22px"><a href="${escapeHtml(input.link)}" style="display:inline-block;background:#6e5bf0;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px">${escapeHtml(text.cta[input.kind])}</a></td></tr>
<tr><td style="padding-top:26px;font-size:12.5px;line-height:1.5;color:#6b6e7b">${escapeHtml(footer)}${stopLine}</td></tr>
</table></td></tr></table></body></html>`,
  };
}

type VerificationCopy = {
  subject: string;
  intro: string;
  code: string;
  expires: string;
  ignore: string;
};
const verificationCopy: Record<Locale, VerificationCopy> = {
  de: {
    subject: 'Dein Filmary-Bestätigungscode: {code}',
    intro:
      'Das Filmary-Konto @{handle} möchte als offizielles Konto von {domain} verifiziert werden und hat diese Adresse als Nachweis angegeben.',
    code: 'Gib diesen Code auf Filmary ein, um zu bestätigen, dass die Adresse zu euch gehört:',
    expires: 'Der Code gilt {minutes} Minuten.',
    ignore:
      'Wenn ihr das nicht wart, ignoriert diese E-Mail einfach. Ohne den Code wird nichts bestätigt.',
  },
  en: {
    subject: 'Your Filmary confirmation code: {code}',
    intro:
      'The Filmary account @{handle} asked to be verified as the official account of {domain} and gave this address as proof.',
    code: 'Enter this code on Filmary to confirm that the address belongs to you:',
    expires: 'The code is valid for {minutes} minutes.',
    ignore:
      'If this was not you, simply ignore this e-mail. Nothing is confirmed without the code.',
  },
  fr: {
    subject: 'Ton code de confirmation Filmary : {code}',
    intro:
      'Le compte Filmary @{handle} demande à être vérifié comme compte officiel de {domain} et a indiqué cette adresse comme preuve.',
    code: 'Saisis ce code sur Filmary pour confirmer que l’adresse vous appartient :',
    expires: 'Le code est valable {minutes} minutes.',
    ignore:
      'Si ce n’était pas vous, ignorez simplement cet e-mail. Rien n’est confirmé sans le code.',
  },
  es: {
    subject: 'Tu código de confirmación de Filmary: {code}',
    intro:
      'La cuenta de Filmary @{handle} ha pedido ser verificada como cuenta oficial de {domain} y ha indicado esta dirección como prueba.',
    code: 'Introduce este código en Filmary para confirmar que la dirección es vuestra:',
    expires: 'El código es válido durante {minutes} minutos.',
    ignore: 'Si no habéis sido vosotros, ignorad este correo. Sin el código no se confirma nada.',
  },
  it: {
    subject: 'Il tuo codice di conferma Filmary: {code}',
    intro:
      'L’account Filmary @{handle} ha chiesto di essere verificato come account ufficiale di {domain} e ha indicato questo indirizzo come prova.',
    code: 'Inserisci questo codice su Filmary per confermare che l’indirizzo è vostro:',
    expires: 'Il codice è valido per {minutes} minuti.',
    ignore:
      'Se non siete stati voi, ignorate questa e-mail. Senza il codice non viene confermato nulla.',
  },
};

/**
 * Code mail for the verification mail proof. Only the requester's handle, the domain and the
 * code go into it (no free text such as the public name), so it cannot carry arbitrary content.
 */
export function renderVerificationCodeMail(input: {
  to: string;
  locale: Locale;
  handle: string;
  domain: string;
  code: string;
  minutes: number;
  origin: string;
}): MailJob {
  const text = verificationCopy[input.locale] ?? verificationCopy.de;
  const fill = (template: string) =>
    template
      .replaceAll('{handle}', input.handle)
      .replaceAll('{domain}', input.domain)
      .replaceAll('{code}', input.code)
      .replaceAll('{minutes}', String(input.minutes));
  const subject = fill(text.subject);
  const intro = fill(text.intro);
  const expires = fill(text.expires);
  const link = input.origin + '/verification';
  return {
    to: input.to,
    subject,
    text: [intro, '', text.code, '', input.code, '', expires, link, '', '—', text.ignore].join(
      '\n',
    ),
    html: `<!doctype html><html lang="${input.locale}"><body style="margin:0;background:#f4f4f7;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#15161b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px">
<tr><td style="font-size:20px;font-weight:800;letter-spacing:-0.02em">filmary<span style="color:#6e5bf0">.</span></td></tr>
<tr><td style="padding-top:18px;font-size:15px;line-height:1.55;color:#3d3f4a">${escapeHtml(intro)}</td></tr>
<tr><td style="padding-top:14px;font-size:15px;line-height:1.55;color:#3d3f4a">${escapeHtml(text.code)}</td></tr>
<tr><td style="padding-top:14px"><span style="display:inline-block;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:0.18em;background:#f1f2f6;border-radius:10px;padding:10px 16px">${escapeHtml(input.code)}</span></td></tr>
<tr><td style="padding-top:12px;font-size:13.5px;color:#6b6e7b">${escapeHtml(expires)}</td></tr>
<tr><td style="padding-top:26px;font-size:12.5px;line-height:1.5;color:#6b6e7b">${escapeHtml(text.ignore)}</td></tr>
</table></td></tr></table></body></html>`,
  };
}
