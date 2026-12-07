const de = {
  'transfer.fileHintLetterboxd':
    'Empfohlen: die komplette Letterboxd-ZIP hochladen, ohne sie zu entpacken. So werden Filme, Bewertungen, Favoriten und Watchlist zusammengeführt. Einzelne exportierte CSV-Dateien gehen ebenfalls.',
  'transfer.fileHintSpreadsheet':
    'Lade deine eigene Excel-Datei (.xlsx) oder eine CSV-Tabelle hoch. Danach kannst du die Zuordnungen prüfen, bevor etwas importiert wird.',
  'transfer.dropTitle': 'Datei hierher ziehen',
  'transfer.dropActive': 'Datei zum Auswählen ablegen',
  'transfer.dropHint': 'ZIP, CSV, XLSX oder JSON · maximal 10 MB',
  'transfer.chooseFile': 'Datei auswählen',
  'transfer.chooseAnother': 'Andere Datei auswählen',
  'transfer.removeFile': 'Datei entfernen',
  'transfer.oneFile':
    'Bitte genau eine Datei auswählen. Für den kompletten Letterboxd-Export die ZIP verwenden.',
  'transfer.invalidFile': 'Bitte eine ZIP-, CSV-, XLSX- oder JSON-Datei auswählen.',
  'transfer.tooLarge': 'Die Datei darf maximal 10 MB groß sein.',
  'transfer.emptyFile': 'Die ausgewählte Datei ist leer.',
  'transfer.visibility': 'Sichtbarkeit für neue Einträge',
  'transfer.visibilityHint':
    'Neue Einträge und Listen erhalten diese Freigabe. Bestehende Freigaben bleiben erhalten. Notizen und Rezensionsentwürfe bleiben privat; dein Profil und deine Bereichsfreigaben begrenzen weiterhin, wer deine Daten sehen kann.',
  'transfer.visibilitySummary': 'Neue Einträge und Listen: {visibility}.',
  'transfer.formatHelp': 'Was wird übernommen?',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'transfer.fileHintLetterboxd':
    'Recommended: upload the complete Letterboxd ZIP without extracting it. Films, ratings, favorites and watchlist are merged together. Individual exported CSV files also work.',
  'transfer.fileHintSpreadsheet':
    'Upload your own Excel file (.xlsx) or CSV spreadsheet. You can review the matches before anything is imported.',
  'transfer.dropTitle': 'Drag your file here',
  'transfer.dropActive': 'Drop to select this file',
  'transfer.dropHint': 'ZIP, CSV, XLSX or JSON · up to 10 MB',
  'transfer.chooseFile': 'Choose file',
  'transfer.chooseAnother': 'Choose another file',
  'transfer.removeFile': 'Remove file',
  'transfer.oneFile':
    'Please select exactly one file. Use the ZIP for a complete Letterboxd export.',
  'transfer.invalidFile': 'Please choose a ZIP, CSV, XLSX or JSON file.',
  'transfer.tooLarge': 'The file must be no larger than 10 MB.',
  'transfer.emptyFile': 'The selected file is empty.',
  'transfer.visibility': 'Visibility for new entries',
  'transfer.visibilityHint':
    'New entries and lists use this visibility. Existing visibility choices are preserved. Notes and review drafts stay private; your profile and section privacy still determine who can see your data.',
  'transfer.visibilitySummary': 'New entries and lists: {visibility}.',
  'transfer.formatHelp': 'What gets imported?',
};
const fr: Messages = {
  'transfer.fileHintLetterboxd':
    'Recommandé : importez le ZIP Letterboxd complet sans le décompresser. Films, évaluations, favoris et liste à voir seront regroupés. Les fichiers CSV exportés séparément sont aussi acceptés.',
  'transfer.fileHintSpreadsheet':
    'Importez votre fichier Excel (.xlsx) ou tableau CSV. Vous pourrez vérifier les correspondances avant toute importation.',
  'transfer.dropTitle': 'Glissez votre fichier ici',
  'transfer.dropActive': 'Déposez pour choisir ce fichier',
  'transfer.dropHint': 'ZIP, CSV, XLSX ou JSON · 10 Mo maximum',
  'transfer.chooseFile': 'Choisir un fichier',
  'transfer.chooseAnother': 'Choisir un autre fichier',
  'transfer.removeFile': 'Retirer le fichier',
  'transfer.oneFile':
    'Choisissez un seul fichier. Utilisez le ZIP pour un export Letterboxd complet.',
  'transfer.invalidFile': 'Choisissez un fichier ZIP, CSV, XLSX ou JSON.',
  'transfer.tooLarge': 'Le fichier ne doit pas dépasser 10 Mo.',
  'transfer.emptyFile': 'Le fichier choisi est vide.',
  'transfer.visibility': 'Visibilité des nouvelles entrées',
  'transfer.visibilityHint':
    'Les nouvelles entrées et listes utilisent cette visibilité. Les réglages existants sont conservés. Notes et brouillons restent privés ; les réglages du profil et des sections limitent toujours l’accès.',
  'transfer.visibilitySummary': 'Nouvelles entrées et listes : {visibility}.',
  'transfer.formatHelp': 'Quelles données sont importées ?',
};
const es: Messages = {
  'transfer.fileHintLetterboxd':
    'Recomendado: sube el ZIP completo de Letterboxd sin descomprimirlo. Se combinarán películas, puntuaciones, favoritos y pendientes. También se aceptan los CSV exportados por separado.',
  'transfer.fileHintSpreadsheet':
    'Sube tu archivo Excel (.xlsx) o tabla CSV. Podrás revisar las coincidencias antes de importar.',
  'transfer.dropTitle': 'Arrastra tu archivo aquí',
  'transfer.dropActive': 'Suelta para seleccionar este archivo',
  'transfer.dropHint': 'ZIP, CSV, XLSX o JSON · hasta 10 MB',
  'transfer.chooseFile': 'Seleccionar archivo',
  'transfer.chooseAnother': 'Seleccionar otro archivo',
  'transfer.removeFile': 'Quitar archivo',
  'transfer.oneFile':
    'Selecciona un solo archivo. Usa el ZIP para una exportación completa de Letterboxd.',
  'transfer.invalidFile': 'Selecciona un archivo ZIP, CSV, XLSX o JSON.',
  'transfer.tooLarge': 'El archivo no puede superar los 10 MB.',
  'transfer.emptyFile': 'El archivo seleccionado está vacío.',
  'transfer.visibility': 'Visibilidad de las nuevas entradas',
  'transfer.visibilityHint':
    'Las nuevas entradas y listas usan esta visibilidad. Se conservan los ajustes existentes. Notas y borradores siguen privados; la privacidad del perfil y las secciones sigue limitando el acceso.',
  'transfer.visibilitySummary': 'Nuevas entradas y listas: {visibility}.',
  'transfer.formatHelp': '¿Qué se importa?',
};
const it: Messages = {
  'transfer.fileHintLetterboxd':
    'Consigliato: carica lo ZIP completo di Letterboxd senza estrarlo. Film, voti, preferiti e lista da vedere saranno uniti. Puoi anche caricare i singoli CSV esportati.',
  'transfer.fileHintSpreadsheet':
    'Carica il tuo file Excel (.xlsx) o tabella CSV. Potrai controllare gli abbinamenti prima di importare.',
  'transfer.dropTitle': 'Trascina qui il file',
  'transfer.dropActive': 'Rilascia per selezionare il file',
  'transfer.dropHint': 'ZIP, CSV, XLSX o JSON · massimo 10 MB',
  'transfer.chooseFile': 'Scegli file',
  'transfer.chooseAnother': 'Scegli un altro file',
  'transfer.removeFile': 'Rimuovi file',
  'transfer.oneFile':
    'Seleziona un solo file. Usa lo ZIP per una esportazione completa di Letterboxd.',
  'transfer.invalidFile': 'Scegli un file ZIP, CSV, XLSX o JSON.',
  'transfer.tooLarge': 'Il file non deve superare 10 MB.',
  'transfer.emptyFile': 'Il file selezionato è vuoto.',
  'transfer.visibility': 'Visibilità delle nuove voci',
  'transfer.visibilityHint':
    'Le nuove voci e liste usano questa visibilità. Le impostazioni esistenti sono conservate. Note e bozze restano private; la privacy del profilo e delle sezioni continua a limitare l’accesso.',
  'transfer.visibilitySummary': 'Nuove voci e liste: {visibility}.',
  'transfer.formatHelp': 'Cosa viene importato?',
};
export const transferUploadMessages = { de, en, fr, es, it };
