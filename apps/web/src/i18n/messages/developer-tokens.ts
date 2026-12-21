const de = {
  'dt.title': 'Persönliche Zugriffstokens',
  'dt.intro':
    'Für eigene Skripte: ein Token liest deine eigene Bibliothek oder deinen Sichtungsverlauf über die API, ohne OAuth-App. Jeder Token läuft ab und lässt sich jederzeit widerrufen.',
  'dt.new': 'Neuer Token',
  'dt.empty': 'Du hast keine aktiven Zugriffstokens.',
  'dt.name': 'Name',
  'dt.namePlaceholder': 'z. B. Backup-Skript',
  'dt.nameHint': 'Nur für dich, damit du Tokens auseinanderhalten kannst.',
  'dt.lifetime': 'Gültigkeit',
  'dt.days': '{count} Tag|{count} Tage',
  'dt.privateNote':
    'Der Token gibt Zugriff auf alle Einträge der gewählten Bereiche, auch private. Behandle ihn wie ein Passwort.',
  'dt.create': 'Token erstellen',
  'dt.created': 'Token erstellt',
  'dt.createdHint':
    'Kopiere den Token jetzt. Taleshelf speichert nur einen Hash und kann ihn dir nicht erneut zeigen.',
  'dt.token': 'Zugriffstoken',
  'dt.revoke': 'Widerrufen',
  'dt.revokeConfirm': '„{name}“ funktioniert danach sofort nicht mehr.',
  'dt.count': '{used} von {total} Tokens',
  'dt.limit': 'Du hast das Limit von {total} aktiven Tokens erreicht.',
} as const;
type Messages = Record<keyof typeof de, string>;

const en: Messages = {
  'dt.title': 'Personal access tokens',
  'dt.intro':
    'For your own scripts: a token reads your own library or watch history through the API, without an OAuth app. Every token expires and can be revoked at any time.',
  'dt.new': 'New token',
  'dt.empty': 'You have no active access tokens.',
  'dt.name': 'Name',
  'dt.namePlaceholder': 'e.g. backup script',
  'dt.nameHint': 'Only for you, to tell tokens apart.',
  'dt.lifetime': 'Valid for',
  'dt.days': '{count} day|{count} days',
  'dt.privateNote':
    'The token can read every entry in the selected areas, including private ones. Treat it like a password.',
  'dt.create': 'Create token',
  'dt.created': 'Token created',
  'dt.createdHint':
    'Copy the token now. Taleshelf only stores a hash and can’t show it to you again.',
  'dt.token': 'Access token',
  'dt.revoke': 'Revoke',
  'dt.revokeConfirm': '“{name}” stops working immediately.',
  'dt.count': '{used} of {total} tokens',
  'dt.limit': 'You have reached the limit of {total} active tokens.',
};

const fr: Messages = {
  'dt.title': 'Jetons d’accès personnels',
  'dt.intro':
    'Pour vos propres scripts : un jeton lit votre bibliothèque ou votre historique via l’API, sans application OAuth. Chaque jeton expire et peut être révoqué à tout moment.',
  'dt.new': 'Nouveau jeton',
  'dt.empty': 'Vous n’avez aucun jeton d’accès actif.',
  'dt.name': 'Nom',
  'dt.namePlaceholder': 'p. ex. script de sauvegarde',
  'dt.nameHint': 'Uniquement pour vous, pour distinguer vos jetons.',
  'dt.lifetime': 'Validité',
  'dt.days': '{count} jour|{count} jours',
  'dt.privateNote':
    'Le jeton lit toutes les entrées des catégories choisies, y compris les privées. Traitez-le comme un mot de passe.',
  'dt.create': 'Créer le jeton',
  'dt.created': 'Jeton créé',
  'dt.createdHint':
    'Copiez le jeton maintenant. Taleshelf n’en conserve qu’une empreinte et ne peut plus l’afficher.',
  'dt.token': 'Jeton d’accès',
  'dt.revoke': 'Révoquer',
  'dt.revokeConfirm': '« {name} » cessera immédiatement de fonctionner.',
  'dt.count': '{used} jetons sur {total}',
  'dt.limit': 'Vous avez atteint la limite de {total} jetons actifs.',
};

const es: Messages = {
  'dt.title': 'Tokens de acceso personales',
  'dt.intro':
    'Para tus propios scripts: un token lee tu biblioteca o tu historial mediante la API, sin aplicación OAuth. Cada token caduca y puede revocarse en cualquier momento.',
  'dt.new': 'Nuevo token',
  'dt.empty': 'No tienes tokens de acceso activos.',
  'dt.name': 'Nombre',
  'dt.namePlaceholder': 'p. ej. script de copia',
  'dt.nameHint': 'Solo para ti, para distinguir los tokens.',
  'dt.lifetime': 'Validez',
  'dt.days': '{count} día|{count} días',
  'dt.privateNote':
    'El token lee todas las entradas de las áreas elegidas, también las privadas. Trátalo como una contraseña.',
  'dt.create': 'Crear token',
  'dt.created': 'Token creado',
  'dt.createdHint':
    'Copia el token ahora. Taleshelf solo guarda un hash y no puede volver a mostrártelo.',
  'dt.token': 'Token de acceso',
  'dt.revoke': 'Revocar',
  'dt.revokeConfirm': '«{name}» dejará de funcionar de inmediato.',
  'dt.count': '{used} de {total} tokens',
  'dt.limit': 'Has alcanzado el límite de {total} tokens activos.',
};

const it: Messages = {
  'dt.title': 'Token di accesso personali',
  'dt.intro':
    'Per i tuoi script: un token legge la tua raccolta o la tua cronologia tramite l’API, senza app OAuth. Ogni token scade e può essere revocato in qualsiasi momento.',
  'dt.new': 'Nuovo token',
  'dt.empty': 'Non hai token di accesso attivi.',
  'dt.name': 'Nome',
  'dt.namePlaceholder': 'ad es. script di backup',
  'dt.nameHint': 'Solo per te, per distinguere i token.',
  'dt.lifetime': 'Validità',
  'dt.days': '{count} giorno|{count} giorni',
  'dt.privateNote':
    'Il token legge tutti gli elementi delle aree scelte, anche quelli privati. Trattalo come una password.',
  'dt.create': 'Crea token',
  'dt.created': 'Token creato',
  'dt.createdHint':
    'Copia il token ora. Taleshelf conserva solo un hash e non può mostrartelo di nuovo.',
  'dt.token': 'Token di accesso',
  'dt.revoke': 'Revoca',
  'dt.revokeConfirm': '«{name}» smetterà subito di funzionare.',
  'dt.count': '{used} di {total} token',
  'dt.limit': 'Hai raggiunto il limite di {total} token attivi.',
};

export const developerTokenMessages = { de, en, fr, es, it };
