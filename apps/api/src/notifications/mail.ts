import type { Locale, NotificationType } from '@filmary/contracts';

/** Rendered e-mail; the worker only delivers it and never reads personal data itself. */
export interface MailJob {
  recipientId?: string;
  postId?: string;
  commentId?: string;
  /** Personal invitation for someone without an account (job name PARTY_INVITE). */
  inviteeId?: string;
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
