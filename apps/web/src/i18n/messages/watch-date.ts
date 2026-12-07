/** Inexact viewing dates ("seen in 2021"), in five locales. */
const de = {
  'wdate.when': 'Wann?',
  'wdate.precision': 'Wie genau weißt du es?',
  'wdate.precision.DAY': 'Genauer Tag',
  'wdate.precision.MONTH': 'Nur Monat',
  'wdate.precision.YEAR': 'Nur Jahr',
  'wdate.precision.UNKNOWN': 'Unbekannt',
  'wdate.day': 'Tag',
  'wdate.month': 'Monat',
  'wdate.year': 'Jahr',
  'wdate.hint':
    'Ungenaue Daten zählen für Watchzeit, Jahr und Monat, aber nicht für Tagesserien, Wochentage und die Aktivitätskarte.',
  'wdate.noDay': 'ohne Tag',
  'wdate.unknown': 'Datum unbekannt',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'wdate.when': 'When?',
  'wdate.precision': 'How exactly do you know?',
  'wdate.precision.DAY': 'Exact day',
  'wdate.precision.MONTH': 'Month only',
  'wdate.precision.YEAR': 'Year only',
  'wdate.precision.UNKNOWN': 'Unknown',
  'wdate.day': 'Day',
  'wdate.month': 'Month',
  'wdate.year': 'Year',
  'wdate.hint':
    'Inexact dates count towards watch time, the year and the month, but not towards day streaks, weekdays or the activity map.',
  'wdate.noDay': 'no day',
  'wdate.unknown': 'Date unknown',
};
const fr: Messages = {
  'wdate.when': 'Quand ?',
  'wdate.precision': 'Avec quelle précision ?',
  'wdate.precision.DAY': 'Jour exact',
  'wdate.precision.MONTH': 'Mois seulement',
  'wdate.precision.YEAR': 'Année seulement',
  'wdate.precision.UNKNOWN': 'Inconnue',
  'wdate.day': 'Jour',
  'wdate.month': 'Mois',
  'wdate.year': 'Année',
  'wdate.hint':
    'Les dates imprécises comptent pour le temps de visionnage, l’année et le mois, mais pas pour les séries de jours, les jours de la semaine ni la carte d’activité.',
  'wdate.noDay': 'sans jour',
  'wdate.unknown': 'Date inconnue',
};
const es: Messages = {
  'wdate.when': '¿Cuándo?',
  'wdate.precision': '¿Con qué precisión lo sabes?',
  'wdate.precision.DAY': 'Día exacto',
  'wdate.precision.MONTH': 'Solo el mes',
  'wdate.precision.YEAR': 'Solo el año',
  'wdate.precision.UNKNOWN': 'Desconocida',
  'wdate.day': 'Día',
  'wdate.month': 'Mes',
  'wdate.year': 'Año',
  'wdate.hint':
    'Las fechas imprecisas cuentan para el tiempo visto, el año y el mes, pero no para rachas de días, días de la semana ni el mapa de actividad.',
  'wdate.noDay': 'sin día',
  'wdate.unknown': 'Fecha desconocida',
};
const it: Messages = {
  'wdate.when': 'Quando?',
  'wdate.precision': 'Quanto sei sicuro?',
  'wdate.precision.DAY': 'Giorno esatto',
  'wdate.precision.MONTH': 'Solo mese',
  'wdate.precision.YEAR': 'Solo anno',
  'wdate.precision.UNKNOWN': 'Sconosciuta',
  'wdate.day': 'Giorno',
  'wdate.month': 'Mese',
  'wdate.year': 'Anno',
  'wdate.hint':
    'Le date imprecise contano per il tempo di visione, l’anno e il mese, ma non per le serie di giorni, i giorni della settimana o la mappa delle attività.',
  'wdate.noDay': 'senza giorno',
  'wdate.unknown': 'Data sconosciuta',
};
export const watchDateMessages = { de, en, fr, es, it };
