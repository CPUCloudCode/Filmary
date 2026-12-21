/** Devices, account deletion and the subscription filters, in all five locales. */
const de = {
  'account.sessionsTitle': 'Angemeldete Geräte',
  'account.sessionsText':
    'Hier siehst du, wo dein Konto gerade angemeldet ist. Melde Geräte ab, die du nicht mehr nutzt oder nicht kennst.',
  'account.thisDevice': 'Dieses Gerät',
  'account.unknownDevice': 'Unbekanntes Gerät',
  'account.lastActive': 'zuletzt aktiv {date}',
  'account.signedIn': 'angemeldet am {date}',
  'account.remembered': 'angemeldet bleiben',
  'account.endSession': 'Abmelden',
  'account.endOthers': 'Alle anderen Geräte abmelden',
  'account.sessionEnded': 'Gerät abgemeldet.',
  'account.sessionsEnded': '{count} Geräte abgemeldet.',
  'account.sessionsNote':
    'Gespeichert werden nur Browser und System – keine IP-Adresse. „Dieses Gerät“ meldest du oben über das Profilmenü ab.',
  'account.deleteTitle': 'Konto löschen',
  'account.deleteText':
    'Löscht dein Taleshelf-Konto mit Bibliothek, Sichtungen, Listen, Bewertungen, Rezensionen, Abos und Einstellungen. Community-Beiträge mit fremden Antworten bleiben als Platzhalter stehen, damit Gespräche lesbar bleiben. Das lässt sich nicht rückgängig machen.',
  'account.deleteButton': 'Konto löschen …',
  'account.exportFirst': 'Vorher Daten exportieren',
  'account.deleteConfirmTitle': 'Konto endgültig löschen?',
  'account.deleteConfirmText': 'Die Löschung erfolgt in zwei Schritten.',
  'account.deleteStep1': 'Taleshelf löscht sofort alle deine Daten und meldet dich überall ab.',
  'account.deleteStep2':
    'Danach bestätigst du beim Anmeldedienst, dass auch dein Login (Nutzername, E-Mail, Passwort) gelöscht wird.',
  'account.deleteType': 'Zur Bestätigung deinen Nutzernamen eingeben: {name}',
  'account.deleteFinal': 'Endgültig löschen',
  'account.deletedTitle': 'Dein Konto wurde gelöscht',
  'account.deletedText':
    'Deine Taleshelf-Daten sind entfernt und du bist überall abgemeldet. Danke, dass du Taleshelf genutzt hast.',
  'account.deletedKeptTitle': 'Deine Taleshelf-Daten sind gelöscht',
  'account.deletedKeptText':
    'Dein Login beim Anmeldedienst besteht aber noch, weil dieser Schritt abgebrochen wurde. Du kannst ihn jetzt löschen. Meldest du dich stattdessen wieder an, beginnst du mit einem leeren Konto.',
  'account.deleteLogin': 'Login jetzt löschen',
  'account.toHome': 'Zur Startseite',
  'searchUi.mine': 'In meinen Abos',
  'searchUi.mineLabel': 'Streaming',
  'searchUi.mineHint': 'Nur Titel in deinen aktiven Abos ({country})',
  'searchUi.mineNone': 'Keine aktiven Abos',
  'searchUi.mineNoneText': 'Hinterlege deine Streamingdienste, um nach deinen Abos zu filtern.',
  'searchUi.mineEmpty': 'In deinen Abos läuft dazu gerade nichts. Probiere andere Filter.',
  'lib.subscribed': 'In meinen Abos',
  'lib.subscribedUnknown':
    'Zu {count} Titel fehlen noch Anbieterdaten – sie werden laufend ergänzt.|Zu {count} Titeln fehlen noch Anbieterdaten – sie werden laufend ergänzt.',
  'streaming.storeBadge': 'Nur Leihen & Kaufen',
  'streaming.storeGroup': 'Shops zum Leihen & Kaufen ({count})',
  'streaming.storeGroupText':
    'Diese Dienste bieten in deinem Land nur Leihen oder Kaufen an und zählen deshalb nie als Abo.',
  'streaming.storeWarning': 'Nur Leihen & Kaufen – zählt nicht als Abo.',
  'streaming.storeReplace': 'Stattdessen {name}',
};
const en: typeof de = {
  'account.sessionsTitle': 'Signed-in devices',
  'account.sessionsText':
    'See where your account is currently signed in. Sign out devices you no longer use or don’t recognise.',
  'account.thisDevice': 'This device',
  'account.unknownDevice': 'Unknown device',
  'account.lastActive': 'last active {date}',
  'account.signedIn': 'signed in on {date}',
  'account.remembered': 'stay signed in',
  'account.endSession': 'Sign out',
  'account.endOthers': 'Sign out all other devices',
  'account.sessionEnded': 'Device signed out.',
  'account.sessionsEnded': '{count} devices signed out.',
  'account.sessionsNote':
    'Only browser and system are stored – no IP address. Sign out this device via the profile menu.',
  'account.deleteTitle': 'Delete account',
  'account.deleteText':
    'Deletes your Taleshelf account with library, viewings, lists, ratings, reviews, subscriptions and settings. Community posts with replies from others remain as placeholders so conversations stay readable. This cannot be undone.',
  'account.deleteButton': 'Delete account …',
  'account.exportFirst': 'Export your data first',
  'account.deleteConfirmTitle': 'Delete your account for good?',
  'account.deleteConfirmText': 'Deletion happens in two steps.',
  'account.deleteStep1':
    'Taleshelf immediately deletes all your data and signs you out everywhere.',
  'account.deleteStep2':
    'Then you confirm with the sign-in service that your login (username, e-mail, password) is deleted too.',
  'account.deleteType': 'Type your username to confirm: {name}',
  'account.deleteFinal': 'Delete for good',
  'account.deletedTitle': 'Your account has been deleted',
  'account.deletedText':
    'Your Taleshelf data is gone and you are signed out everywhere. Thank you for using Taleshelf.',
  'account.deletedKeptTitle': 'Your Taleshelf data has been deleted',
  'account.deletedKeptText':
    'Your login at the sign-in service still exists because that step was cancelled. You can delete it now. If you sign in again instead, you start with an empty account.',
  'account.deleteLogin': 'Delete login now',
  'account.toHome': 'Go to the start page',
  'searchUi.mine': 'In my subscriptions',
  'searchUi.mineLabel': 'Streaming',
  'searchUi.mineHint': 'Only titles in your active subscriptions ({country})',
  'searchUi.mineNone': 'No active subscriptions',
  'searchUi.mineNoneText': 'Add your streaming services to filter by your subscriptions.',
  'searchUi.mineEmpty': 'Nothing matching is in your subscriptions right now. Try other filters.',
  'lib.subscribed': 'In my subscriptions',
  'lib.subscribedUnknown':
    'Availability data is still missing for {count} title – it is being added continuously.|Availability data is still missing for {count} titles – it is being added continuously.',
  'streaming.storeBadge': 'Rent & buy only',
  'streaming.storeGroup': 'Rent & buy shops ({count})',
  'streaming.storeGroupText':
    'In your country these services only offer rentals or purchases, so they never count as a subscription.',
  'streaming.storeWarning': 'Rent & buy only – does not count as a subscription.',
  'streaming.storeReplace': 'Use {name} instead',
};
const fr: typeof de = {
  'account.sessionsTitle': 'Appareils connectés',
  'account.sessionsText':
    'Vois où ton compte est actuellement connecté. Déconnecte les appareils que tu n’utilises plus ou que tu ne reconnais pas.',
  'account.thisDevice': 'Cet appareil',
  'account.unknownDevice': 'Appareil inconnu',
  'account.lastActive': 'dernière activité {date}',
  'account.signedIn': 'connecté le {date}',
  'account.remembered': 'rester connecté',
  'account.endSession': 'Déconnecter',
  'account.endOthers': 'Déconnecter tous les autres appareils',
  'account.sessionEnded': 'Appareil déconnecté.',
  'account.sessionsEnded': '{count} appareils déconnectés.',
  'account.sessionsNote':
    'Seuls le navigateur et le système sont enregistrés – aucune adresse IP. Déconnecte cet appareil via le menu du profil.',
  'account.deleteTitle': 'Supprimer le compte',
  'account.deleteText':
    'Supprime ton compte Taleshelf avec bibliothèque, visionnages, listes, notes, critiques, abonnements et paramètres. Les publications ayant des réponses d’autres personnes restent sous forme d’espace réservé pour que les échanges restent lisibles. Action irréversible.',
  'account.deleteButton': 'Supprimer le compte …',
  'account.exportFirst': 'Exporter d’abord tes données',
  'account.deleteConfirmTitle': 'Supprimer définitivement ton compte ?',
  'account.deleteConfirmText': 'La suppression se fait en deux étapes.',
  'account.deleteStep1':
    'Taleshelf supprime immédiatement toutes tes données et te déconnecte partout.',
  'account.deleteStep2':
    'Ensuite, tu confirmes auprès du service de connexion que ton identifiant (nom d’utilisateur, e-mail, mot de passe) est aussi supprimé.',
  'account.deleteType': 'Saisis ton nom d’utilisateur pour confirmer : {name}',
  'account.deleteFinal': 'Supprimer définitivement',
  'account.deletedTitle': 'Ton compte a été supprimé',
  'account.deletedText':
    'Tes données Taleshelf sont supprimées et tu es déconnecté partout. Merci d’avoir utilisé Taleshelf.',
  'account.deletedKeptTitle': 'Tes données Taleshelf ont été supprimées',
  'account.deletedKeptText':
    'Ton identifiant auprès du service de connexion existe encore, car cette étape a été annulée. Tu peux le supprimer maintenant. Si tu te reconnectes à la place, tu repars avec un compte vide.',
  'account.deleteLogin': 'Supprimer l’identifiant maintenant',
  'account.toHome': 'Vers l’accueil',
  'searchUi.mine': 'Dans mes abonnements',
  'searchUi.mineLabel': 'Streaming',
  'searchUi.mineHint': 'Seulement les titres de tes abonnements actifs ({country})',
  'searchUi.mineNone': 'Aucun abonnement actif',
  'searchUi.mineNoneText': 'Ajoute tes services de streaming pour filtrer selon tes abonnements.',
  'searchUi.mineEmpty':
    'Rien de correspondant dans tes abonnements pour l’instant. Essaie d’autres filtres.',
  'lib.subscribed': 'Dans mes abonnements',
  'lib.subscribedUnknown':
    'Les données de disponibilité manquent encore pour {count} titre – elles sont complétées en continu.|Les données de disponibilité manquent encore pour {count} titres – elles sont complétées en continu.',
  'streaming.storeBadge': 'Location et achat seulement',
  'streaming.storeGroup': 'Boutiques de location et d’achat ({count})',
  'streaming.storeGroupText':
    'Dans ton pays, ces services ne proposent que la location ou l’achat ; ils ne comptent donc jamais comme abonnement.',
  'streaming.storeWarning': 'Location et achat seulement – ne compte pas comme abonnement.',
  'streaming.storeReplace': 'Plutôt {name}',
};
const es: typeof de = {
  'account.sessionsTitle': 'Dispositivos conectados',
  'account.sessionsText':
    'Mira dónde está conectada tu cuenta ahora mismo. Cierra la sesión en dispositivos que ya no uses o no reconozcas.',
  'account.thisDevice': 'Este dispositivo',
  'account.unknownDevice': 'Dispositivo desconocido',
  'account.lastActive': 'última actividad {date}',
  'account.signedIn': 'conectado el {date}',
  'account.remembered': 'mantener la sesión',
  'account.endSession': 'Cerrar sesión',
  'account.endOthers': 'Cerrar sesión en todos los demás dispositivos',
  'account.sessionEnded': 'Sesión cerrada en el dispositivo.',
  'account.sessionsEnded': 'Sesión cerrada en {count} dispositivos.',
  'account.sessionsNote':
    'Solo se guardan navegador y sistema, sin dirección IP. Cierra la sesión de este dispositivo desde el menú del perfil.',
  'account.deleteTitle': 'Eliminar cuenta',
  'account.deleteText':
    'Elimina tu cuenta de Taleshelf con biblioteca, visionados, listas, valoraciones, reseñas, suscripciones y ajustes. Las publicaciones con respuestas de otras personas quedan como marcadores para que las conversaciones sigan siendo legibles. No se puede deshacer.',
  'account.deleteButton': 'Eliminar cuenta …',
  'account.exportFirst': 'Exportar antes tus datos',
  'account.deleteConfirmTitle': '¿Eliminar tu cuenta definitivamente?',
  'account.deleteConfirmText': 'La eliminación se hace en dos pasos.',
  'account.deleteStep1':
    'Taleshelf elimina de inmediato todos tus datos y cierra tu sesión en todas partes.',
  'account.deleteStep2':
    'Después confirmas en el servicio de inicio de sesión que también se elimine tu acceso (usuario, correo, contraseña).',
  'account.deleteType': 'Escribe tu nombre de usuario para confirmar: {name}',
  'account.deleteFinal': 'Eliminar definitivamente',
  'account.deletedTitle': 'Tu cuenta se ha eliminado',
  'account.deletedText':
    'Tus datos de Taleshelf se han borrado y has cerrado sesión en todas partes. Gracias por usar Taleshelf.',
  'account.deletedKeptTitle': 'Tus datos de Taleshelf se han eliminado',
  'account.deletedKeptText':
    'Tu acceso en el servicio de inicio de sesión sigue existiendo porque ese paso se canceló. Puedes eliminarlo ahora. Si vuelves a iniciar sesión, empezarás con una cuenta vacía.',
  'account.deleteLogin': 'Eliminar acceso ahora',
  'account.toHome': 'Ir al inicio',
  'searchUi.mine': 'En mis suscripciones',
  'searchUi.mineLabel': 'Streaming',
  'searchUi.mineHint': 'Solo títulos de tus suscripciones activas ({country})',
  'searchUi.mineNone': 'Sin suscripciones activas',
  'searchUi.mineNoneText': 'Añade tus servicios de streaming para filtrar por tus suscripciones.',
  'searchUi.mineEmpty':
    'Ahora mismo no hay nada que coincida en tus suscripciones. Prueba otros filtros.',
  'lib.subscribed': 'En mis suscripciones',
  'lib.subscribedUnknown':
    'Aún faltan datos de disponibilidad de {count} título; se completan continuamente.|Aún faltan datos de disponibilidad de {count} títulos; se completan continuamente.',
  'streaming.storeBadge': 'Solo alquiler y compra',
  'streaming.storeGroup': 'Tiendas de alquiler y compra ({count})',
  'streaming.storeGroupText':
    'En tu país estos servicios solo ofrecen alquiler o compra, así que nunca cuentan como suscripción.',
  'streaming.storeWarning': 'Solo alquiler y compra: no cuenta como suscripción.',
  'streaming.storeReplace': 'Mejor {name}',
};
const it: typeof de = {
  'account.sessionsTitle': 'Dispositivi connessi',
  'account.sessionsText':
    'Vedi dove il tuo account è connesso in questo momento. Disconnetti i dispositivi che non usi più o che non riconosci.',
  'account.thisDevice': 'Questo dispositivo',
  'account.unknownDevice': 'Dispositivo sconosciuto',
  'account.lastActive': 'ultima attività {date}',
  'account.signedIn': 'connesso il {date}',
  'account.remembered': 'resta connesso',
  'account.endSession': 'Disconnetti',
  'account.endOthers': 'Disconnetti tutti gli altri dispositivi',
  'account.sessionEnded': 'Dispositivo disconnesso.',
  'account.sessionsEnded': '{count} dispositivi disconnessi.',
  'account.sessionsNote':
    'Vengono salvati solo browser e sistema, nessun indirizzo IP. Disconnetti questo dispositivo dal menu del profilo.',
  'account.deleteTitle': 'Elimina account',
  'account.deleteText':
    'Elimina il tuo account Taleshelf con libreria, visioni, liste, voti, recensioni, abbonamenti e impostazioni. I post con risposte di altre persone restano come segnaposto, così le conversazioni restano leggibili. Non si può annullare.',
  'account.deleteButton': 'Elimina account …',
  'account.exportFirst': 'Esporta prima i tuoi dati',
  'account.deleteConfirmTitle': 'Eliminare definitivamente l’account?',
  'account.deleteConfirmText': 'L’eliminazione avviene in due passaggi.',
  'account.deleteStep1': 'Taleshelf elimina subito tutti i tuoi dati e ti disconnette ovunque.',
  'account.deleteStep2':
    'Poi confermi presso il servizio di accesso che anche il tuo login (nome utente, e-mail, password) venga eliminato.',
  'account.deleteType': 'Digita il tuo nome utente per confermare: {name}',
  'account.deleteFinal': 'Elimina definitivamente',
  'account.deletedTitle': 'Il tuo account è stato eliminato',
  'account.deletedText':
    'I tuoi dati Taleshelf sono stati rimossi e sei disconnesso ovunque. Grazie per aver usato Taleshelf.',
  'account.deletedKeptTitle': 'I tuoi dati Taleshelf sono stati eliminati',
  'account.deletedKeptText':
    'Il tuo login presso il servizio di accesso esiste ancora perché quel passaggio è stato annullato. Puoi eliminarlo adesso. Se invece accedi di nuovo, ricominci con un account vuoto.',
  'account.deleteLogin': 'Elimina subito il login',
  'account.toHome': 'Vai alla home',
  'searchUi.mine': 'Nei miei abbonamenti',
  'searchUi.mineLabel': 'Streaming',
  'searchUi.mineHint': 'Solo titoli dei tuoi abbonamenti attivi ({country})',
  'searchUi.mineNone': 'Nessun abbonamento attivo',
  'searchUi.mineNoneText': 'Aggiungi i tuoi servizi di streaming per filtrare per abbonamento.',
  'searchUi.mineEmpty':
    'Al momento non c’è nulla di adatto nei tuoi abbonamenti. Prova altri filtri.',
  'lib.subscribed': 'Nei miei abbonamenti',
  'lib.subscribedUnknown':
    'Mancano ancora i dati di disponibilità per {count} titolo: vengono aggiunti di continuo.|Mancano ancora i dati di disponibilità per {count} titoli: vengono aggiunti di continuo.',
  'streaming.storeBadge': 'Solo noleggio e acquisto',
  'streaming.storeGroup': 'Negozi di noleggio e acquisto ({count})',
  'streaming.storeGroupText':
    'Nel tuo paese questi servizi offrono solo noleggio o acquisto, quindi non contano mai come abbonamento.',
  'streaming.storeWarning': 'Solo noleggio e acquisto: non conta come abbonamento.',
  'streaming.storeReplace': 'Usa {name}',
};

export const accountMessages = { de, en, fr, es, it };
