const de = {
  'settings.timezone': 'Zeitzone',
  'settings.timezoneText':
    'Datum und Uhrzeit werden in deiner Zeitzone angezeigt, auch bei Rezensionen und Kommentaren. Sommer- und Winterzeit werden automatisch berücksichtigt.',
  'settings.timezoneSearch': 'Zeitzone oder Stadt suchen …',
  'settings.timezoneEmpty': 'Keine passende Zeitzone gefunden.',
  'settings.timezoneDevice': 'Zeitzone dieses Geräts übernehmen',
  'settings.timezoneSaved': 'Zeitzone gespeichert.',
  'settings.timezonePreview': 'Beispiel: {date}',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'settings.timezone': 'Time zone',
  'settings.timezoneText':
    'Dates and times use your time zone, including reviews and comments. Daylight saving time is handled automatically.',
  'settings.timezoneSearch': 'Search time zones or cities …',
  'settings.timezoneEmpty': 'No matching time zone found.',
  'settings.timezoneDevice': 'Use this device’s time zone',
  'settings.timezoneSaved': 'Time zone saved.',
  'settings.timezonePreview': 'Example: {date}',
};
const fr: Messages = {
  'settings.timezone': 'Fuseau horaire',
  'settings.timezoneText':
    'Les dates et heures suivent votre fuseau horaire, y compris dans les critiques et commentaires. Le passage à l’heure d’été ou d’hiver est automatique.',
  'settings.timezoneSearch': 'Rechercher un fuseau horaire ou une ville…',
  'settings.timezoneEmpty': 'Aucun fuseau horaire correspondant.',
  'settings.timezoneDevice': 'Utiliser le fuseau horaire de cet appareil',
  'settings.timezoneSaved': 'Fuseau horaire enregistré.',
  'settings.timezonePreview': 'Exemple : {date}',
};
const es: Messages = {
  'settings.timezone': 'Zona horaria',
  'settings.timezoneText':
    'Las fechas y horas se muestran en tu zona horaria, también en las reseñas y los comentarios. El horario de verano se ajusta automáticamente.',
  'settings.timezoneSearch': 'Buscar zona horaria o ciudad…',
  'settings.timezoneEmpty': 'No se encontró ninguna zona horaria.',
  'settings.timezoneDevice': 'Usar la zona horaria de este dispositivo',
  'settings.timezoneSaved': 'Zona horaria guardada.',
  'settings.timezonePreview': 'Ejemplo: {date}',
};
const it: Messages = {
  'settings.timezone': 'Fuso orario',
  'settings.timezoneText':
    'Date e orari seguono il tuo fuso orario, anche nelle recensioni e nei commenti. Il passaggio all’ora legale o solare è automatico.',
  'settings.timezoneSearch': 'Cerca un fuso orario o una città…',
  'settings.timezoneEmpty': 'Nessun fuso orario corrispondente.',
  'settings.timezoneDevice': 'Usa il fuso orario di questo dispositivo',
  'settings.timezoneSaved': 'Fuso orario salvato.',
  'settings.timezonePreview': 'Esempio: {date}',
};
export const timeZoneMessages = { de, en, fr, es, it };
