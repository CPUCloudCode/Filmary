/** Profile badges for connected TMDB and Trakt accounts, in five locales. */
const de = {
  'service.badgeLabel': '{name}-Konto verbunden',
  'service.tmdb.tip': 'Dieses Profil hat ein eigenes TMDB-Konto mit Filmary verbunden.',
  'service.trakt.tip.MEMBER': 'Dieses Profil hat ein eigenes Trakt-Konto mit Filmary verbunden.',
  'service.trakt.tip.VIP':
    'Dieses Profil hat ein eigenes Trakt-Konto mit Filmary verbunden. Das Konto hat Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Dieses Profil hat ein eigenes Trakt-Konto mit Filmary verbunden. Das Konto ist Trakt VIP Executive Producer.',
  'service.notEndorsed':
    'Filmary nutzt {name}, wird aber nicht von {name} unterstützt oder zertifiziert.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer bei Trakt.',
  'trakt.tierHint.VIP': 'Hat ein Trakt-VIP-Abo.',
  'trakt.tierHint.MEMBER': 'Hat ein verbundenes Trakt-Konto.',
  'profile.copyHandle': 'Klicken, um den Benutzernamen zu kopieren',
  'profile.handleCopied': 'Benutzername kopiert',
  'profile.copyFailed': 'Kopieren ist hier nicht möglich.',
  'profile.onlyYou': 'Nur du siehst diese Angabe.',
  'trakt.showBadge': 'Trakt-Abzeichen auf meinem Profil anzeigen',
  'trakt.badgeHint':
    'Zeigt das Trakt-Logo mit deiner Stufe neben deinem Namen. Die Stufe wird bei jedem Abgleich aktualisiert.',
};
type Keys = keyof typeof de;

const en: Record<Keys, string> = {
  'service.badgeLabel': '{name} account connected',
  'service.tmdb.tip': 'This profile has connected its own TMDB account to Filmary.',
  'service.trakt.tip.MEMBER': 'This profile has connected its own Trakt account to Filmary.',
  'service.trakt.tip.VIP':
    'This profile has connected its own Trakt account to Filmary. The account has Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'This profile has connected its own Trakt account to Filmary. The account is a Trakt VIP Executive Producer.',
  'service.notEndorsed': 'Filmary uses {name} but is not endorsed or certified by {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer at Trakt.',
  'trakt.tierHint.VIP': 'Has a Trakt VIP subscription.',
  'trakt.tierHint.MEMBER': 'Has a connected Trakt account.',
  'profile.copyHandle': 'Click to copy the username',
  'profile.handleCopied': 'Username copied',
  'profile.copyFailed': 'Copying is not possible here.',
  'profile.onlyYou': 'Only you see this label.',
  'trakt.showBadge': 'Show the Trakt badge on my profile',
  'trakt.badgeHint':
    'Shows the Trakt logo with your tier next to your name. The tier is refreshed with every sync.',
};

const fr: Record<Keys, string> = {
  'service.badgeLabel': 'Compte {name} connecté',
  'service.tmdb.tip': 'Ce profil a connecté son propre compte TMDB à Filmary.',
  'service.trakt.tip.MEMBER': 'Ce profil a connecté son propre compte Trakt à Filmary.',
  'service.trakt.tip.VIP':
    'Ce profil a connecté son propre compte Trakt à Filmary. Le compte a Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Ce profil a connecté son propre compte Trakt à Filmary. Le compte est Trakt VIP Executive Producer.',
  'service.notEndorsed': 'Filmary utilise {name} mais n’est ni approuvé ni certifié par {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer chez Trakt.',
  'trakt.tierHint.VIP': 'A un abonnement Trakt VIP.',
  'trakt.tierHint.MEMBER': 'A un compte Trakt connecté.',
  'profile.copyHandle': 'Clique pour copier le nom d’utilisateur',
  'profile.handleCopied': 'Nom d’utilisateur copié',
  'profile.copyFailed': 'La copie n’est pas possible ici.',
  'profile.onlyYou': 'Toi seul vois cette indication.',
  'trakt.showBadge': 'Afficher le badge Trakt sur mon profil',
  'trakt.badgeHint':
    'Affiche le logo Trakt avec ton niveau à côté de ton nom. Le niveau est mis à jour à chaque synchronisation.',
};

const es: Record<Keys, string> = {
  'service.badgeLabel': 'Cuenta de {name} conectada',
  'service.tmdb.tip': 'Este perfil ha conectado su propia cuenta de TMDB con Filmary.',
  'service.trakt.tip.MEMBER': 'Este perfil ha conectado su propia cuenta de Trakt con Filmary.',
  'service.trakt.tip.VIP':
    'Este perfil ha conectado su propia cuenta de Trakt con Filmary. La cuenta tiene Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Este perfil ha conectado su propia cuenta de Trakt con Filmary. La cuenta es Trakt VIP Executive Producer.',
  'service.notEndorsed': 'Filmary usa {name}, pero no está respaldado ni certificado por {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer en Trakt.',
  'trakt.tierHint.VIP': 'Tiene una suscripción Trakt VIP.',
  'trakt.tierHint.MEMBER': 'Tiene una cuenta de Trakt conectada.',
  'profile.copyHandle': 'Haz clic para copiar el nombre de usuario',
  'profile.handleCopied': 'Nombre de usuario copiado',
  'profile.copyFailed': 'Aquí no se puede copiar.',
  'profile.onlyYou': 'Solo tú ves esta indicación.',
  'trakt.showBadge': 'Mostrar la insignia de Trakt en mi perfil',
  'trakt.badgeHint':
    'Muestra el logo de Trakt con tu nivel junto a tu nombre. El nivel se actualiza en cada sincronización.',
};

const it: Record<Keys, string> = {
  'service.badgeLabel': 'Account {name} collegato',
  'service.tmdb.tip': 'Questo profilo ha collegato il proprio account TMDB a Filmary.',
  'service.trakt.tip.MEMBER': 'Questo profilo ha collegato il proprio account Trakt a Filmary.',
  'service.trakt.tip.VIP':
    'Questo profilo ha collegato il proprio account Trakt a Filmary. L’account ha Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Questo profilo ha collegato il proprio account Trakt a Filmary. L’account è Trakt VIP Executive Producer.',
  'service.notEndorsed': 'Filmary usa {name}, ma non è approvato né certificato da {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer su Trakt.',
  'trakt.tierHint.VIP': 'Ha un abbonamento Trakt VIP.',
  'trakt.tierHint.MEMBER': 'Ha un account Trakt collegato.',
  'profile.copyHandle': 'Clicca per copiare il nome utente',
  'profile.handleCopied': 'Nome utente copiato',
  'profile.copyFailed': 'Qui non è possibile copiare.',
  'profile.onlyYou': 'Solo tu vedi questa indicazione.',
  'trakt.showBadge': 'Mostra il badge Trakt sul mio profilo',
  'trakt.badgeHint':
    'Mostra il logo Trakt con il tuo livello accanto al tuo nome. Il livello si aggiorna a ogni sincronizzazione.',
};

export const serviceBadgeMessages = { de, en, fr, es, it };
