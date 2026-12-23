/** Trakt account connection, in five locales (sync texts: trakt-sync.ts). */
const de = {
  'traktc.disclaimer':
    'Taleshelf nutzt Trakt, wird aber nicht von Trakt unterstützt oder zertifiziert.',
  'connections.expand': '{name} ausklappen',
  'connections.collapse': '{name} einklappen',
  'traktc.title': 'Trakt',
  'traktc.intro':
    'Verlauf, Bewertungen, Merkliste und Favoriten mit deinem Trakt-Konto abgleichen – in der Richtung, die du festlegst, mit Vorschau, Konfliktregeln und auf Wunsch automatisch.',
  'traktc.state.unavailable': 'Nicht eingerichtet',
  'traktc.state.connected': 'Verbunden',
  'traktc.state.disconnected': 'Nicht verbunden',
  'traktc.unavailable':
    'Die Trakt-Verbindung ist auf diesem Server nicht eingerichtet (TRAKT_CLIENT_ID fehlt). Der Import einer Trakt-Exportdatei unter „Daten“ funktioniert trotzdem.',
  'traktc.connect': 'Mit Trakt verbinden',
  'traktc.connectedAs': 'Verbunden als {name}',
  'traktc.lastImport': 'Zuletzt abgerufen: {date}',
  'traktc.never': 'Noch nicht abgerufen.',
  'traktc.import': 'Einmalig komplett importieren',
  'traktc.importing': 'Trakt wird abgerufen …',
  'traktc.importStarted':
    'Trakt-Daten abgerufen. Prüfe die Vorschau unter „Daten“, bevor etwas übernommen wird.',
  'traktc.openPreview': 'Zur Vorschau',
  'traktc.disconnect': 'Trennen',
  'traktc.disconnectConfirm':
    'Trakt-Verbindung trennen? Die Zugangsdaten werden gelöscht und bei Trakt widerrufen; bereits übernommene Einträge bleiben.',
  'traktc.disconnected': 'Trakt-Verbindung getrennt.',
  'traktc.result.connected': 'Trakt-Konto verbunden.',
  'traktc.result.denied': 'Die Verbindung wurde bei Trakt abgelehnt.',
  'traktc.result.expired': 'Die Anmeldung ist abgelaufen. Bitte erneut verbinden.',
  'traktc.result.failed': 'Die Verbindung mit Trakt ist fehlgeschlagen.',
  'traktc.result.notInvited':
    'Trakt hat dein Konto für Taleshelf noch nicht freigeschaltet. Bitte das Taleshelf-Team um eine Einladung und prüfe, ob du bei Trakt mit dem richtigen Konto angemeldet bist.',
  'traktc.result.taken':
    'Dieses Trakt-Konto ist bereits mit einem anderen Taleshelf-Konto verbunden.',
  'traktc.orConnect': 'Ohne Datei: Trakt-Konto unter „Verbindungen“ verbinden und direkt abrufen.',
};
const en: Record<keyof typeof de, string> = {
  'traktc.disclaimer': 'Taleshelf uses Trakt but is not endorsed or certified by Trakt.',
  'connections.expand': 'Expand {name}',
  'connections.collapse': 'Collapse {name}',
  'traktc.title': 'Trakt',
  'traktc.intro':
    'Sync history, ratings, watchlist and favourites with your Trakt account – in the direction you choose, with preview, conflict rules and automatically if you like.',
  'traktc.state.unavailable': 'Not set up',
  'traktc.state.connected': 'Connected',
  'traktc.state.disconnected': 'Not connected',
  'traktc.unavailable':
    'The Trakt connection is not set up on this server (TRAKT_CLIENT_ID is missing). Importing a Trakt export file under “Data” still works.',
  'traktc.connect': 'Connect Trakt',
  'traktc.connectedAs': 'Connected as {name}',
  'traktc.lastImport': 'Last fetched: {date}',
  'traktc.never': 'Not fetched yet.',
  'traktc.import': 'Import everything once',
  'traktc.importing': 'Fetching Trakt …',
  'traktc.importStarted':
    'Trakt data fetched. Check the preview under “Data” before anything is applied.',
  'traktc.openPreview': 'Open preview',
  'traktc.disconnect': 'Disconnect',
  'traktc.disconnectConfirm':
    'Disconnect Trakt? The credentials are deleted and revoked at Trakt; entries already imported stay.',
  'traktc.disconnected': 'Trakt disconnected.',
  'traktc.result.connected': 'Trakt account connected.',
  'traktc.result.denied': 'The connection was declined at Trakt.',
  'traktc.result.expired': 'The sign-in expired. Please connect again.',
  'traktc.result.failed': 'Connecting to Trakt failed.',
  'traktc.result.notInvited':
    'Trakt has not opened Taleshelf for your account yet. Ask the Taleshelf team for an invitation and check that you are signed in to Trakt with the right account.',
  'traktc.result.taken': 'This Trakt account is already connected to another Taleshelf account.',
  'traktc.orConnect':
    'No file needed: connect your Trakt account under “Connections” and fetch directly.',
};
const fr: Record<keyof typeof de, string> = {
  'traktc.disclaimer': 'Taleshelf utilise Trakt mais n’est ni approuvé ni certifié par Trakt.',
  'connections.expand': 'Déplier {name}',
  'connections.collapse': 'Replier {name}',
  'traktc.title': 'Trakt',
  'traktc.intro':
    'Synchronise historique, notes, liste à voir et favoris avec ton compte Trakt – dans le sens que tu choisis, avec aperçu, règles de conflit et, si tu veux, automatiquement.',
  'traktc.state.unavailable': 'Non configuré',
  'traktc.state.connected': 'Connecté',
  'traktc.state.disconnected': 'Non connecté',
  'traktc.unavailable':
    'La connexion Trakt n’est pas configurée sur ce serveur (TRAKT_CLIENT_ID manque). L’import d’un fichier d’export Trakt sous « Données » reste possible.',
  'traktc.connect': 'Connecter Trakt',
  'traktc.connectedAs': 'Connecté en tant que {name}',
  'traktc.lastImport': 'Dernière récupération : {date}',
  'traktc.never': 'Pas encore récupéré.',
  'traktc.import': 'Tout importer une fois',
  'traktc.importing': 'Récupération de Trakt …',
  'traktc.importStarted':
    'Données Trakt récupérées. Vérifiez l’aperçu sous « Données » avant toute reprise.',
  'traktc.openPreview': 'Voir l’aperçu',
  'traktc.disconnect': 'Déconnecter',
  'traktc.disconnectConfirm':
    'Déconnecter Trakt ? Les identifiants sont supprimés et révoqués chez Trakt ; les entrées déjà reprises restent.',
  'traktc.disconnected': 'Trakt déconnecté.',
  'traktc.result.connected': 'Compte Trakt connecté.',
  'traktc.result.denied': 'La connexion a été refusée sur Trakt.',
  'traktc.result.expired': 'La connexion a expiré. Veuillez recommencer.',
  'traktc.result.failed': 'La connexion à Trakt a échoué.',
  'traktc.result.notInvited':
    'Trakt n’a pas encore autorisé Taleshelf pour votre compte. Demandez une invitation à l’équipe Taleshelf et vérifiez que vous êtes connecté à Trakt avec le bon compte.',
  'traktc.result.taken': 'Ce compte Trakt est déjà lié à un autre compte Taleshelf.',
  'traktc.orConnect':
    'Sans fichier : connectez votre compte Trakt sous « Connexions » et récupérez directement.',
};
const es: Record<keyof typeof de, string> = {
  'traktc.disclaimer': 'Taleshelf usa Trakt, pero no está respaldado ni certificado por Trakt.',
  'connections.expand': 'Desplegar {name}',
  'connections.collapse': 'Contraer {name}',
  'traktc.title': 'Trakt',
  'traktc.intro':
    'Sincroniza historial, valoraciones, pendientes y favoritos con tu cuenta de Trakt: en la dirección que elijas, con vista previa, reglas de conflicto y, si quieres, de forma automática.',
  'traktc.state.unavailable': 'Sin configurar',
  'traktc.state.connected': 'Conectado',
  'traktc.state.disconnected': 'Sin conectar',
  'traktc.unavailable':
    'La conexión con Trakt no está configurada en este servidor (falta TRAKT_CLIENT_ID). Importar un archivo de exportación de Trakt en «Datos» sigue funcionando.',
  'traktc.connect': 'Conectar Trakt',
  'traktc.connectedAs': 'Conectado como {name}',
  'traktc.lastImport': 'Última consulta: {date}',
  'traktc.never': 'Aún no consultado.',
  'traktc.import': 'Importar todo una vez',
  'traktc.importing': 'Consultando Trakt …',
  'traktc.importStarted':
    'Datos de Trakt obtenidos. Revisa la vista previa en «Datos» antes de aplicar nada.',
  'traktc.openPreview': 'Ver vista previa',
  'traktc.disconnect': 'Desconectar',
  'traktc.disconnectConfirm':
    '¿Desconectar Trakt? Las credenciales se eliminan y se revocan en Trakt; las entradas ya importadas se mantienen.',
  'traktc.disconnected': 'Trakt desconectado.',
  'traktc.result.connected': 'Cuenta de Trakt conectada.',
  'traktc.result.denied': 'La conexión fue rechazada en Trakt.',
  'traktc.result.expired': 'El inicio de sesión caducó. Vuelve a conectar.',
  'traktc.result.failed': 'No se pudo conectar con Trakt.',
  'traktc.result.notInvited':
    'Trakt aún no ha habilitado Taleshelf para tu cuenta. Pide una invitación al equipo de Taleshelf y comprueba que has iniciado sesión en Trakt con la cuenta correcta.',
  'traktc.result.taken': 'Esta cuenta de Trakt ya está conectada a otra cuenta de Taleshelf.',
  'traktc.orConnect':
    'Sin archivo: conecta tu cuenta de Trakt en «Conexiones» y tráela directamente.',
};
const it: Record<keyof typeof de, string> = {
  'traktc.disclaimer': 'Taleshelf usa Trakt ma non è approvato né certificato da Trakt.',
  'connections.expand': 'Espandi {name}',
  'connections.collapse': 'Comprimi {name}',
  'traktc.title': 'Trakt',
  'traktc.intro':
    'Sincronizza cronologia, voti, da vedere e preferiti con il tuo account Trakt: nella direzione che scegli, con anteprima, regole per i conflitti e, se vuoi, in automatico.',
  'traktc.state.unavailable': 'Non configurato',
  'traktc.state.connected': 'Collegato',
  'traktc.state.disconnected': 'Non collegato',
  'traktc.unavailable':
    'Il collegamento a Trakt non è configurato su questo server (manca TRAKT_CLIENT_ID). L’importazione di un file di esportazione Trakt in «Dati» funziona comunque.',
  'traktc.connect': 'Collega Trakt',
  'traktc.connectedAs': 'Collegato come {name}',
  'traktc.lastImport': 'Ultimo recupero: {date}',
  'traktc.never': 'Non ancora recuperato.',
  'traktc.import': 'Importa tutto una volta',
  'traktc.importing': 'Recupero da Trakt …',
  'traktc.importStarted':
    'Dati Trakt recuperati. Controlla l’anteprima in «Dati» prima di applicare qualcosa.',
  'traktc.openPreview': 'Apri anteprima',
  'traktc.disconnect': 'Scollega',
  'traktc.disconnectConfirm':
    'Scollegare Trakt? Le credenziali vengono eliminate e revocate su Trakt; le voci già importate restano.',
  'traktc.disconnected': 'Trakt scollegato.',
  'traktc.result.connected': 'Account Trakt collegato.',
  'traktc.result.denied': 'Il collegamento è stato rifiutato su Trakt.',
  'traktc.result.expired': 'L’accesso è scaduto. Collega di nuovo.',
  'traktc.result.failed': 'Il collegamento a Trakt non è riuscito.',
  'traktc.result.notInvited':
    'Trakt non ha ancora abilitato Taleshelf per il tuo account. Chiedi un invito al team di Taleshelf e controlla di aver effettuato l’accesso a Trakt con l’account giusto.',
  'traktc.result.taken': 'Questo account Trakt è già collegato a un altro account Taleshelf.',
  'traktc.orConnect':
    'Senza file: collega il tuo account Trakt in «Collegamenti» e recupera direttamente.',
};
export const traktConnectionMessages = { de, en, fr, es, it };
