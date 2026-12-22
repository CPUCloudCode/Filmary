/** Import sources as cards with a short how-to, the transfer steps and Netflix specifics. */
const de = {
  'transfer.sourceFormat.netflix': 'Titelverlauf · CSV',
  'transfer.sourceFormat.letterboxd': 'Datenexport · ZIP oder CSV',
  'transfer.sourceFormat.trakt': 'Datenexport · ZIP oder JSON',
  'transfer.sourceFormat.spreadsheet': 'CSV oder Excel',
  'transfer.sourceFormat.taleshelf': 'Wiederherstellung · ZIP',
  'transfer.howTo': 'So bekommst du die Datei',
  'transfer.takes': 'Was übernommen wird',
  'transfer.guide.netflix.1':
    'Öffne im Browser {link} und wähle das Profil, dessen Verlauf du übernehmen willst.',
  'transfer.guide.netflix.2': 'Scrolle ans Ende der Liste und klicke auf „Alle herunterladen“.',
  'transfer.guide.netflix.3':
    'Lade die Datei NetflixViewingHistory.csv hier hoch, ohne sie zu öffnen oder zu ändern.',
  'transfer.guide.letterboxd.1':
    'Öffne bei Letterboxd Settings → Data und wähle „Export your data“.',
  'transfer.guide.letterboxd.2':
    'Lade die ZIP-Datei so hoch, wie sie ist; einzelne CSV-Dateien gehen auch.',
  'transfer.guide.trakt.1': 'Fordere bei Trakt unter Settings → Data den Export an.',
  'transfer.guide.trakt.2':
    'Lade die ZIP oder einzelne JSON-Dateien daraus hoch – oder verbinde Trakt direkt.',
  'transfer.guide.spreadsheet.1':
    'Eine Zeile pro Titel oder Folge; Spalten wie Titel, Jahr, Bewertung und Gesehen am werden erkannt.',
  'transfer.guide.spreadsheet.2':
    'Eigene Spaltennamen ordnest du unten unter „Eigene Spalten zuordnen“ zu.',
  'transfer.guide.taleshelf.1':
    'Fordere unten unter „Daten exportieren“ ein Taleshelf-Archiv an und lade es herunter.',
  'transfer.guide.taleshelf.2':
    'Lade die ZIP oder die taleshelf.json hier hoch; was wiederhergestellt wird, wählst du in der Vorschau.',
  'transfer.fileHintNetflix':
    'Filme und Folgen mit dem Tag, an dem du sie gesehen hast. Netflix nennt nur Titel und Datum: Filme werden über Name und Erscheinen vor deiner Sichtung gefunden, Folgen über ihren Titel in der Serie bei TMDB. Bewertungen und Jahr enthält die Datei nicht.',
  'transfer.netflixSafety':
    'Sichtungen, die schon in deinem Tagebuch stehen, werden nicht doppelt angelegt; Bewertungen und Notizen bleiben unberührt. Unklare Titel prüfst du vor dem Import.',
  'transfer.options': 'Für neue Einträge',
  'transfer.step.upload': 'Hochladen',
  'transfer.step.match': 'Zuordnen',
  'transfer.step.review': 'Prüfen',
  'transfer.step.apply': 'Übernehmen',
  'transfer.count.total': 'Titel',
  'transfer.count.ready': 'zugeordnet',
  'transfer.count.review': 'zu prüfen',
  'transfer.count.skipped': 'übersprungen',
  'transfer.count.applied': 'übernommen',
  'transfer.row.READY': 'Zugeordnet',
  'transfer.row.REVIEW': 'Zu prüfen',
  'transfer.row.SKIPPED': 'Übersprungen',
  'transfer.row.APPLIED': 'Übernommen',
  'transfer.row.PENDING': 'Wird zugeordnet',
  'transfer.row.UNDONE': 'Zurückgenommen',
  'transfer.newViewings': '{count} Sichtung neu|{count} Sichtungen neu',
  'transfer.newEpisodes': '{count} Folge neu|{count} Folgen neu',
  'transfer.alreadyLogged': '{count} schon im Tagebuch',
  'transfer.unmatchedEpisodes':
    '{count} Folge bei TMDB nicht gefunden|{count} Folgen bei TMDB nicht gefunden',
  'transfer.candidateShow': 'Serie',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'transfer.sourceFormat.netflix': 'Viewing activity · CSV',
  'transfer.sourceFormat.letterboxd': 'Data export · ZIP or CSV',
  'transfer.sourceFormat.trakt': 'Data export · ZIP or JSON',
  'transfer.sourceFormat.spreadsheet': 'CSV or Excel',
  'transfer.sourceFormat.taleshelf': 'Restore · ZIP',
  'transfer.howTo': 'How to get the file',
  'transfer.takes': 'What is imported',
  'transfer.guide.netflix.1':
    'Open {link} in your browser and pick the profile whose history you want.',
  'transfer.guide.netflix.2': 'Scroll to the end of the list and click “Download all”.',
  'transfer.guide.netflix.3':
    'Upload NetflixViewingHistory.csv here without opening or editing it.',
  'transfer.guide.letterboxd.1':
    'On Letterboxd, open Settings → Data and choose “Export your data”.',
  'transfer.guide.letterboxd.2': 'Upload the ZIP as it is; single CSV files work too.',
  'transfer.guide.trakt.1': 'Request the export on Trakt under Settings → Data.',
  'transfer.guide.trakt.2':
    'Upload the ZIP or single JSON files from it – or connect Trakt directly.',
  'transfer.guide.spreadsheet.1':
    'One row per title or episode; columns such as title, year, rating and watched date are recognised.',
  'transfer.guide.spreadsheet.2': 'Map your own column names below under “Map custom columns”.',
  'transfer.guide.taleshelf.1':
    'Request a Taleshelf archive below under “Export data” and download it.',
  'transfer.guide.taleshelf.2':
    'Upload the ZIP or taleshelf.json here; choose what to restore in the preview.',
  'transfer.fileHintNetflix':
    'Films and episodes with the day you watched them. Netflix only lists title and date: films are found by name and release before your viewing, episodes by their title within the show on TMDB. The file has no ratings or years.',
  'transfer.netflixSafety':
    'Viewings already in your diary are not added twice; ratings and notes stay untouched. Unclear titles are yours to check before the import.',
  'transfer.options': 'For new entries',
  'transfer.step.upload': 'Upload',
  'transfer.step.match': 'Match',
  'transfer.step.review': 'Review',
  'transfer.step.apply': 'Import',
  'transfer.count.total': 'titles',
  'transfer.count.ready': 'matched',
  'transfer.count.review': 'to review',
  'transfer.count.skipped': 'skipped',
  'transfer.count.applied': 'imported',
  'transfer.row.READY': 'Matched',
  'transfer.row.REVIEW': 'To review',
  'transfer.row.SKIPPED': 'Skipped',
  'transfer.row.APPLIED': 'Imported',
  'transfer.row.PENDING': 'Matching',
  'transfer.row.UNDONE': 'Undone',
  'transfer.newViewings': '{count} new viewing|{count} new viewings',
  'transfer.newEpisodes': '{count} new episode|{count} new episodes',
  'transfer.alreadyLogged': '{count} already in your diary',
  'transfer.unmatchedEpisodes':
    '{count} episode not found on TMDB|{count} episodes not found on TMDB',
  'transfer.candidateShow': 'Series',
};
const fr: Messages = {
  'transfer.sourceFormat.netflix': 'Historique · CSV',
  'transfer.sourceFormat.letterboxd': 'Export · ZIP ou CSV',
  'transfer.sourceFormat.trakt': 'Export · ZIP ou JSON',
  'transfer.sourceFormat.spreadsheet': 'CSV ou Excel',
  'transfer.sourceFormat.taleshelf': 'Restauration · ZIP',
  'transfer.howTo': 'Obtenir le fichier',
  'transfer.takes': 'Ce qui est importé',
  'transfer.guide.netflix.1':
    'Ouvre {link} dans ton navigateur et choisis le profil dont tu veux l’historique.',
  'transfer.guide.netflix.2': 'Fais défiler jusqu’en bas et clique sur « Tout télécharger ».',
  'transfer.guide.netflix.3': 'Importe ici NetflixViewingHistory.csv sans l’ouvrir ni le modifier.',
  'transfer.guide.letterboxd.1':
    'Sur Letterboxd, ouvre Settings → Data et choisis « Export your data ».',
  'transfer.guide.letterboxd.2':
    'Importe le ZIP tel quel ; des fichiers CSV séparés fonctionnent aussi.',
  'transfer.guide.trakt.1': 'Demande l’export sur Trakt dans Settings → Data.',
  'transfer.guide.trakt.2': 'Importe le ZIP ou des fichiers JSON – ou connecte Trakt directement.',
  'transfer.guide.spreadsheet.1':
    'Une ligne par titre ou épisode ; les colonnes titre, année, note et date de visionnage sont reconnues.',
  'transfer.guide.spreadsheet.2':
    'Associe tes propres colonnes plus bas dans « Associer vos colonnes ».',
  'transfer.guide.taleshelf.1':
    'Demande une archive Taleshelf plus bas dans « Exporter les données » et télécharge-la.',
  'transfer.guide.taleshelf.2':
    'Importe le ZIP ou taleshelf.json ici ; choisis ce qui est restauré dans l’aperçu.',
  'transfer.fileHintNetflix':
    'Films et épisodes avec le jour où tu les as vus. Netflix ne donne que le titre et la date : les films sont trouvés par leur nom et leur sortie avant ton visionnage, les épisodes par leur titre dans la série sur TMDB. Le fichier ne contient ni notes ni années.',
  'transfer.netflixSafety':
    'Les visionnages déjà dans ton journal ne sont pas ajoutés deux fois ; les notes et remarques restent intactes. Tu vérifies les titres incertains avant l’import.',
  'transfer.options': 'Pour les nouvelles entrées',
  'transfer.step.upload': 'Envoyer',
  'transfer.step.match': 'Associer',
  'transfer.step.review': 'Vérifier',
  'transfer.step.apply': 'Importer',
  'transfer.count.total': 'titres',
  'transfer.count.ready': 'associés',
  'transfer.count.review': 'à vérifier',
  'transfer.count.skipped': 'ignorés',
  'transfer.count.applied': 'importés',
  'transfer.row.READY': 'Associé',
  'transfer.row.REVIEW': 'À vérifier',
  'transfer.row.SKIPPED': 'Ignoré',
  'transfer.row.APPLIED': 'Importé',
  'transfer.row.PENDING': 'Association…',
  'transfer.row.UNDONE': 'Annulé',
  'transfer.newViewings': '{count} nouveau visionnage|{count} nouveaux visionnages',
  'transfer.newEpisodes': '{count} nouvel épisode|{count} nouveaux épisodes',
  'transfer.alreadyLogged': '{count} déjà dans ton journal',
  'transfer.unmatchedEpisodes':
    '{count} épisode introuvable sur TMDB|{count} épisodes introuvables sur TMDB',
  'transfer.candidateShow': 'Série',
};
const es: Messages = {
  'transfer.sourceFormat.netflix': 'Historial · CSV',
  'transfer.sourceFormat.letterboxd': 'Exportación · ZIP o CSV',
  'transfer.sourceFormat.trakt': 'Exportación · ZIP o JSON',
  'transfer.sourceFormat.spreadsheet': 'CSV o Excel',
  'transfer.sourceFormat.taleshelf': 'Restaurar · ZIP',
  'transfer.howTo': 'Cómo conseguir el archivo',
  'transfer.takes': 'Qué se importa',
  'transfer.guide.netflix.1':
    'Abre {link} en el navegador y elige el perfil cuyo historial quieres.',
  'transfer.guide.netflix.2': 'Baja hasta el final de la lista y pulsa «Descargar todo».',
  'transfer.guide.netflix.3': 'Sube aquí NetflixViewingHistory.csv sin abrirlo ni modificarlo.',
  'transfer.guide.letterboxd.1': 'En Letterboxd, abre Settings → Data y elige «Export your data».',
  'transfer.guide.letterboxd.2': 'Sube el ZIP tal cual; también sirven archivos CSV sueltos.',
  'transfer.guide.trakt.1': 'Solicita la exportación en Trakt en Settings → Data.',
  'transfer.guide.trakt.2': 'Sube el ZIP o archivos JSON sueltos, o conecta Trakt directamente.',
  'transfer.guide.spreadsheet.1':
    'Una fila por título o episodio; se reconocen columnas como título, año, valoración y fecha vista.',
  'transfer.guide.spreadsheet.2':
    'Asigna tus propios nombres de columna abajo en «Asignar columnas propias».',
  'transfer.guide.taleshelf.1':
    'Solicita un archivo de Taleshelf abajo en «Exportar datos» y descárgalo.',
  'transfer.guide.taleshelf.2':
    'Sube el ZIP o taleshelf.json aquí; en la vista previa eliges qué se restaura.',
  'transfer.fileHintNetflix':
    'Películas y episodios con el día en que los viste. Netflix solo da título y fecha: las películas se buscan por nombre y estreno anterior a tu visionado, los episodios por su título dentro de la serie en TMDB. El archivo no tiene valoraciones ni años.',
  'transfer.netflixSafety':
    'Los visionados que ya están en tu diario no se duplican; las valoraciones y notas no se tocan. Los títulos dudosos los revisas antes de importar.',
  'transfer.options': 'Para entradas nuevas',
  'transfer.step.upload': 'Subir',
  'transfer.step.match': 'Asignar',
  'transfer.step.review': 'Revisar',
  'transfer.step.apply': 'Importar',
  'transfer.count.total': 'títulos',
  'transfer.count.ready': 'asignados',
  'transfer.count.review': 'por revisar',
  'transfer.count.skipped': 'omitidos',
  'transfer.count.applied': 'importados',
  'transfer.row.READY': 'Asignado',
  'transfer.row.REVIEW': 'Por revisar',
  'transfer.row.SKIPPED': 'Omitido',
  'transfer.row.APPLIED': 'Importado',
  'transfer.row.PENDING': 'Asignando',
  'transfer.row.UNDONE': 'Deshecho',
  'transfer.newViewings': '{count} visionado nuevo|{count} visionados nuevos',
  'transfer.newEpisodes': '{count} episodio nuevo|{count} episodios nuevos',
  'transfer.alreadyLogged': '{count} ya en tu diario',
  'transfer.unmatchedEpisodes':
    '{count} episodio no encontrado en TMDB|{count} episodios no encontrados en TMDB',
  'transfer.candidateShow': 'Serie',
};
const it: Messages = {
  'transfer.sourceFormat.netflix': 'Cronologia · CSV',
  'transfer.sourceFormat.letterboxd': 'Esportazione · ZIP o CSV',
  'transfer.sourceFormat.trakt': 'Esportazione · ZIP o JSON',
  'transfer.sourceFormat.spreadsheet': 'CSV o Excel',
  'transfer.sourceFormat.taleshelf': 'Ripristino · ZIP',
  'transfer.howTo': 'Come ottenere il file',
  'transfer.takes': 'Cosa viene importato',
  'transfer.guide.netflix.1':
    'Apri {link} nel browser e scegli il profilo di cui vuoi la cronologia.',
  'transfer.guide.netflix.2': 'Scorri fino in fondo all’elenco e clicca su «Scarica tutto».',
  'transfer.guide.netflix.3': 'Carica qui NetflixViewingHistory.csv senza aprirlo né modificarlo.',
  'transfer.guide.letterboxd.1': 'Su Letterboxd apri Settings → Data e scegli «Export your data».',
  'transfer.guide.letterboxd.2': 'Carica lo ZIP così com’è; vanno bene anche singoli file CSV.',
  'transfer.guide.trakt.1': 'Richiedi l’esportazione su Trakt in Settings → Data.',
  'transfer.guide.trakt.2': 'Carica lo ZIP o singoli file JSON, oppure collega Trakt direttamente.',
  'transfer.guide.spreadsheet.1':
    'Una riga per titolo o episodio; colonne come titolo, anno, voto e data di visione vengono riconosciute.',
  'transfer.guide.spreadsheet.2':
    'Abbina i nomi delle tue colonne più sotto in «Associa colonne personalizzate».',
  'transfer.guide.taleshelf.1':
    'Richiedi un archivio Taleshelf più sotto in «Esporta dati» e scaricalo.',
  'transfer.guide.taleshelf.2':
    'Carica qui lo ZIP o taleshelf.json; nell’anteprima scegli cosa ripristinare.',
  'transfer.fileHintNetflix':
    'Film ed episodi con il giorno in cui li hai visti. Netflix indica solo titolo e data: i film vengono trovati per nome e uscita prima della visione, gli episodi per titolo all’interno della serie su TMDB. Il file non contiene voti né anni.',
  'transfer.netflixSafety':
    'Le visioni già nel diario non vengono duplicate; voti e note restano invariati. I titoli incerti li controlli prima dell’importazione.',
  'transfer.options': 'Per le nuove voci',
  'transfer.step.upload': 'Carica',
  'transfer.step.match': 'Abbina',
  'transfer.step.review': 'Controlla',
  'transfer.step.apply': 'Importa',
  'transfer.count.total': 'titoli',
  'transfer.count.ready': 'abbinati',
  'transfer.count.review': 'da controllare',
  'transfer.count.skipped': 'saltati',
  'transfer.count.applied': 'importati',
  'transfer.row.READY': 'Abbinato',
  'transfer.row.REVIEW': 'Da controllare',
  'transfer.row.SKIPPED': 'Saltato',
  'transfer.row.APPLIED': 'Importato',
  'transfer.row.PENDING': 'Abbinamento',
  'transfer.row.UNDONE': 'Annullato',
  'transfer.newViewings': '{count} nuova visione|{count} nuove visioni',
  'transfer.newEpisodes': '{count} nuovo episodio|{count} nuovi episodi',
  'transfer.alreadyLogged': '{count} già nel diario',
  'transfer.unmatchedEpisodes':
    '{count} episodio non trovato su TMDB|{count} episodi non trovati su TMDB',
  'transfer.candidateShow': 'Serie',
};
export const transferSourceMessages = { de, en, fr, es, it };
