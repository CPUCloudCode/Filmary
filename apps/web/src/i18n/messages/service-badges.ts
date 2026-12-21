/** Profile badges for connected TMDB and Trakt accounts, in five locales. */
const de = {
  'service.badgeLabel': '{name}-Konto verbunden',
  'service.tmdb.tip': 'Dieses Profil hat ein eigenes TMDB-Konto mit TaleShelf verbunden.',
  'service.trakt.tip.MEMBER': 'Dieses Profil hat ein eigenes Trakt-Konto mit TaleShelf verbunden.',
  'service.trakt.tip.VIP':
    'Dieses Profil hat ein eigenes Trakt-Konto mit TaleShelf verbunden. Das Konto hat Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Dieses Profil hat ein eigenes Trakt-Konto mit TaleShelf verbunden. Das Konto ist Trakt VIP Executive Producer.',
  'service.notEndorsed':
    'TaleShelf nutzt {name}, wird aber nicht von {name} unterstützt oder zertifiziert.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer bei Trakt.',
  'trakt.tierHint.VIP': 'Hat ein Trakt-VIP-Abo.',
  'trakt.tierHint.MEMBER': 'Hat ein verbundenes Trakt-Konto.',
  'profile.copyHandle': 'Klicken, um den Benutzernamen zu kopieren',
  'profile.handleCopied': 'Benutzername kopiert',
  'profile.copyFailed': 'Kopieren ist hier nicht möglich.',
  'trakt.showBadge': 'Trakt-Abzeichen auf meinem Profil anzeigen',
  'trakt.badgeHint':
    'Zeigt das Trakt-Logo mit deiner Stufe neben deinem Namen. Die Stufe wird bei jedem Abgleich aktualisiert.',
};
type Keys = keyof typeof de;

const en: Record<Keys, string> = {
  'service.badgeLabel': '{name} account connected',
  'service.tmdb.tip': 'This profile has connected its own TMDB account to TaleShelf.',
  'service.trakt.tip.MEMBER': 'This profile has connected its own Trakt account to TaleShelf.',
  'service.trakt.tip.VIP':
    'This profile has connected its own Trakt account to TaleShelf. The account has Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'This profile has connected its own Trakt account to TaleShelf. The account is a Trakt VIP Executive Producer.',
  'service.notEndorsed': 'TaleShelf uses {name} but is not endorsed or certified by {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer at Trakt.',
  'trakt.tierHint.VIP': 'Has a Trakt VIP subscription.',
  'trakt.tierHint.MEMBER': 'Has a connected Trakt account.',
  'profile.copyHandle': 'Click to copy the username',
  'profile.handleCopied': 'Username copied',
  'profile.copyFailed': 'Copying is not possible here.',
  'trakt.showBadge': 'Show the Trakt badge on my profile',
  'trakt.badgeHint':
    'Shows the Trakt logo with your tier next to your name. The tier is refreshed with every sync.',
};

const fr: Record<Keys, string> = {
  'service.badgeLabel': 'Compte {name} connecté',
  'service.tmdb.tip': 'Ce profil a connecté son propre compte TMDB à TaleShelf.',
  'service.trakt.tip.MEMBER': 'Ce profil a connecté son propre compte Trakt à TaleShelf.',
  'service.trakt.tip.VIP':
    'Ce profil a connecté son propre compte Trakt à TaleShelf. Le compte a Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Ce profil a connecté son propre compte Trakt à TaleShelf. Le compte est Trakt VIP Executive Producer.',
  'service.notEndorsed': 'TaleShelf utilise {name} mais n’est ni approuvé ni certifié par {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer chez Trakt.',
  'trakt.tierHint.VIP': 'A un abonnement Trakt VIP.',
  'trakt.tierHint.MEMBER': 'A un compte Trakt connecté.',
  'profile.copyHandle': 'Clique pour copier le nom d’utilisateur',
  'profile.handleCopied': 'Nom d’utilisateur copié',
  'profile.copyFailed': 'La copie n’est pas possible ici.',
  'trakt.showBadge': 'Afficher le badge Trakt sur mon profil',
  'trakt.badgeHint':
    'Affiche le logo Trakt avec ton niveau à côté de ton nom. Le niveau est mis à jour à chaque synchronisation.',
};

const es: Record<Keys, string> = {
  'service.badgeLabel': 'Cuenta de {name} conectada',
  'service.tmdb.tip': 'Este perfil ha conectado su propia cuenta de TMDB con TaleShelf.',
  'service.trakt.tip.MEMBER': 'Este perfil ha conectado su propia cuenta de Trakt con TaleShelf.',
  'service.trakt.tip.VIP':
    'Este perfil ha conectado su propia cuenta de Trakt con TaleShelf. La cuenta tiene Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Este perfil ha conectado su propia cuenta de Trakt con TaleShelf. La cuenta es Trakt VIP Executive Producer.',
  'service.notEndorsed': 'TaleShelf usa {name}, pero no está respaldado ni certificado por {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer en Trakt.',
  'trakt.tierHint.VIP': 'Tiene una suscripción Trakt VIP.',
  'trakt.tierHint.MEMBER': 'Tiene una cuenta de Trakt conectada.',
  'profile.copyHandle': 'Haz clic para copiar el nombre de usuario',
  'profile.handleCopied': 'Nombre de usuario copiado',
  'profile.copyFailed': 'Aquí no se puede copiar.',
  'trakt.showBadge': 'Mostrar la insignia de Trakt en mi perfil',
  'trakt.badgeHint':
    'Muestra el logo de Trakt con tu nivel junto a tu nombre. El nivel se actualiza en cada sincronización.',
};

const it: Record<Keys, string> = {
  'service.badgeLabel': 'Account {name} collegato',
  'service.tmdb.tip': 'Questo profilo ha collegato il proprio account TMDB a TaleShelf.',
  'service.trakt.tip.MEMBER': 'Questo profilo ha collegato il proprio account Trakt a TaleShelf.',
  'service.trakt.tip.VIP':
    'Questo profilo ha collegato il proprio account Trakt a TaleShelf. L’account ha Trakt VIP.',
  'service.trakt.tip.VIP_EP':
    'Questo profilo ha collegato il proprio account Trakt a TaleShelf. L’account è Trakt VIP Executive Producer.',
  'service.notEndorsed': 'TaleShelf usa {name}, ma non è approvato né certificato da {name}.',
  'trakt.tier.VIP_EP': 'Trakt VIP EP',
  'trakt.tier.VIP': 'Trakt VIP',
  'trakt.tier.MEMBER': 'Trakt',
  'trakt.tierHint.VIP_EP': 'VIP Executive Producer su Trakt.',
  'trakt.tierHint.VIP': 'Ha un abbonamento Trakt VIP.',
  'trakt.tierHint.MEMBER': 'Ha un account Trakt collegato.',
  'profile.copyHandle': 'Clicca per copiare il nome utente',
  'profile.handleCopied': 'Nome utente copiato',
  'profile.copyFailed': 'Qui non è possibile copiare.',
  'trakt.showBadge': 'Mostra il badge Trakt sul mio profilo',
  'trakt.badgeHint':
    'Mostra il logo Trakt con il tuo livello accanto al tuo nome. Il livello si aggiorna a ogni sincronizzazione.',
};

export const serviceBadgeMessages = { de, en, fr, es, it };
