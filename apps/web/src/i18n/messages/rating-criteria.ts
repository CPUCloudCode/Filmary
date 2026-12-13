/** Own ratings by criteria (F05): editor section and the private "what shapes your rating" panel. */
const de = {
  'criteria.direction': 'Regie',
  'criteria.consistency': 'Konstanz',
  'criteria.narration': 'Erzählweise',
  'criteria.focus.MOVIE': 'Schwerpunkt Inszenierung',
  'criteria.focus.TV': 'Schwerpunkt Handlung und Figuren',
  'criteria.focus.BOOK': 'Schwerpunkt Stil und Welt',
  'criteria.focusHint': 'Doppelt gewichtet, wenn bewertet: {criteria}. Gilt für diesen Vorschlag.',
  'criteria.title': 'Nach Kriterien bewerten',
  'criteria.hint':
    'Optional und nur für dich: Bewerte einzelne Aspekte. Deine Gesamtwertung bleibt so, wie du sie setzt.',
  'criteria.story': 'Handlung',
  'criteria.characters': 'Figuren',
  'criteria.acting': 'Schauspiel',
  'criteria.atmosphere': 'Atmosphäre',
  'criteria.visuals': 'Bild & Inszenierung',
  'criteria.pacing': 'Tempo & Spannung',
  'criteria.sound': 'Musik & Ton',
  'criteria.writing': 'Sprache & Stil',
  'criteria.world': 'Welt & Setting',
  'criteria.impact': 'Nachwirkung',
  'criteria.hintAuto':
    'Optional und nur für dich: Bewerte einzelne Aspekte. Eine leere Gesamtwertung ergibt sich automatisch aus dem Mittel; eine bestehende ersetzen wir nur nach Rückfrage.',
  'criteria.auto': 'Gesamtwertung automatisch aus Kriterien',
  'criteria.autoHint':
    'Das Mittel deiner Kriterien wird auf deiner Skala zur Gesamtwertung. Hast du schon eine, fragen wir beim Speichern, ob die neue übernommen werden soll.',
  'criteria.confirm':
    'Neue Gesamtwertung übernehmen? Aus deinen Kriterien ergibt sich {next}, gespeichert ist {current}.',
  'criteria.confirmAdopt': '{next} übernehmen',
  'criteria.confirmKeep': '{current} behalten',
  'criteria.suggestion':
    'Mittel aus {count} Kriterium: {value}|Mittel aus {count} Kriterien: {value}',
  'criteria.adopt': 'Als Gesamtwertung übernehmen',
  'criteria.adopted': 'Entspricht deiner Gesamtwertung',
  'criteria.statsTitle': 'Was deine Wertung prägt',
  'criteria.titles': '{count} Titel|{count} Titel',
  'criteria.statsEmpty':
    'Bewerte im Editor unter „Nach Kriterien bewerten“ einzelne Aspekte wie Handlung oder Atmosphäre. Hier siehst du dann, was deine Gesamtwertungen am meisten bestimmt.',
  'criteria.strongest': 'Am deutlichsten folgt deine Gesamtwertung diesem Kriterium: {criterion}.',
  'criteria.noStrongest':
    'Keines deiner Kriterien bestimmt deine Gesamtwertung deutlich – du wägst offenbar alles zusammen ab.',
  'criteria.notEnough':
    'Ab {count} Titeln mit Kriterium und Gesamtwertung siehst du, was deine Wertung prägt.',
  'criteria.barsLabel': 'Dein Durchschnitt je Kriterium',
  'criteria.link.strong': 'prägt stark',
  'criteria.link.medium': 'prägt mittel',
  'criteria.link.weak': 'prägt kaum',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'criteria.direction': 'Direction',
  'criteria.consistency': 'Consistency',
  'criteria.narration': 'Narrative voice',
  'criteria.focus.MOVIE': 'Focus on filmmaking',
  'criteria.focus.TV': 'Focus on story and characters',
  'criteria.focus.BOOK': 'Focus on style and world',
  'criteria.focusHint': 'If rated, these count double in this suggestion: {criteria}.',
  'criteria.title': 'Rate by criteria',
  'criteria.hint':
    'Optional and only for you: rate single aspects. Your overall rating stays exactly as you set it.',
  'criteria.story': 'Story',
  'criteria.characters': 'Characters',
  'criteria.acting': 'Acting',
  'criteria.atmosphere': 'Atmosphere',
  'criteria.visuals': 'Visuals & direction',
  'criteria.pacing': 'Pacing & tension',
  'criteria.sound': 'Music & sound',
  'criteria.writing': 'Writing & style',
  'criteria.world': 'World & setting',
  'criteria.impact': 'Lasting impact',
  'criteria.hintAuto':
    'Optional and only for you: rate single aspects. An empty overall rating follows their mean automatically; an existing one is only replaced after asking.',
  'criteria.auto': 'Overall rating from criteria',
  'criteria.autoHint':
    'The mean of your criteria becomes your overall rating on your scale. If you already have one, saving asks whether to take the new one.',
  'criteria.confirm':
    'Use the new overall rating? Your criteria come to {next}, your saved rating is {current}.',
  'criteria.confirmAdopt': 'Use {next}',
  'criteria.confirmKeep': 'Keep {current}',
  'criteria.suggestion': 'Mean of {count} criterion: {value}|Mean of {count} criteria: {value}',
  'criteria.adopt': 'Use as overall rating',
  'criteria.adopted': 'Matches your overall rating',
  'criteria.statsTitle': 'What shapes your rating',
  'criteria.titles': '{count} title|{count} titles',
  'criteria.statsEmpty':
    'Rate single aspects such as story or atmosphere in the editor under “Rate by criteria”. This panel then shows what drives your overall ratings most.',
  'criteria.strongest': 'Your overall rating follows this criterion most closely: {criterion}.',
  'criteria.noStrongest':
    'None of your criteria clearly drives your overall rating – you seem to weigh everything together.',
  'criteria.notEnough':
    'Once {count} titles have a criterion and an overall rating, you will see what shapes your rating.',
  'criteria.barsLabel': 'Your average per criterion',
  'criteria.link.strong': 'strong influence',
  'criteria.link.medium': 'some influence',
  'criteria.link.weak': 'little influence',
};
const fr: Messages = {
  'criteria.direction': 'Réalisation',
  'criteria.consistency': 'Constance',
  'criteria.narration': 'Narration',
  'criteria.focus.MOVIE': 'Priorité à la mise en scène',
  'criteria.focus.TV': 'Priorité à l’histoire et aux personnages',
  'criteria.focus.BOOK': 'Priorité au style et à l’univers',
  'criteria.focusHint':
    'Si ces critères sont notés, ils comptent double pour cette suggestion : {criteria}.',
  'criteria.title': 'Noter par critères',
  'criteria.hint':
    'Facultatif et visible par toi seul : note des aspects précis. Ta note globale reste celle que tu choisis.',
  'criteria.story': 'Histoire',
  'criteria.characters': 'Personnages',
  'criteria.acting': 'Jeu d’acteur',
  'criteria.atmosphere': 'Atmosphère',
  'criteria.visuals': 'Image et mise en scène',
  'criteria.pacing': 'Rythme et suspense',
  'criteria.sound': 'Musique et son',
  'criteria.writing': 'Écriture et style',
  'criteria.world': 'Univers et cadre',
  'criteria.impact': 'Impact durable',
  'criteria.hintAuto':
    'Facultatif et visible par toi seul : note des aspects précis. Une note globale vide suit automatiquement leur moyenne ; une note existante n’est remplacée qu’après confirmation.',
  'criteria.auto': 'Note globale à partir des critères',
  'criteria.autoHint':
    'La moyenne de tes critères devient ta note globale sur ton échelle. Si tu en as déjà une, l’enregistrement te demande s’il faut prendre la nouvelle.',
  'criteria.confirm':
    'Utiliser la nouvelle note globale ? Tes critères donnent {next}, ta note enregistrée est {current}.',
  'criteria.confirmAdopt': 'Prendre {next}',
  'criteria.confirmKeep': 'Garder {current}',
  'criteria.suggestion':
    'Moyenne de {count} critère : {value}|Moyenne de {count} critères : {value}',
  'criteria.adopt': 'Utiliser comme note globale',
  'criteria.adopted': 'Correspond à ta note globale',
  'criteria.statsTitle': 'Ce qui façonne ta note',
  'criteria.titles': '{count} titre|{count} titres',
  'criteria.statsEmpty':
    'Dans l’éditeur, sous « Noter par critères », note des aspects comme l’histoire ou l’atmosphère. Tu verras ici ce qui détermine le plus tes notes globales.',
  'criteria.strongest': 'Ta note globale suit surtout ce critère : {criterion}.',
  'criteria.noStrongest':
    'Aucun critère ne détermine nettement ta note globale – tu sembles tout peser ensemble.',
  'criteria.notEnough':
    'À partir de {count} titres avec un critère et une note globale, tu verras ce qui façonne ta note.',
  'criteria.barsLabel': 'Ta moyenne par critère',
  'criteria.link.strong': 'influence forte',
  'criteria.link.medium': 'influence moyenne',
  'criteria.link.weak': 'influence faible',
};
const es: Messages = {
  'criteria.direction': 'Dirección',
  'criteria.consistency': 'Consistencia',
  'criteria.narration': 'Narración',
  'criteria.focus.MOVIE': 'Dar más peso a la puesta en escena',
  'criteria.focus.TV': 'Dar más peso a la historia y los personajes',
  'criteria.focus.BOOK': 'Dar más peso al estilo y al mundo',
  'criteria.focusHint':
    'Si están puntuados, estos criterios cuentan doble en la sugerencia: {criteria}.',
  'criteria.title': 'Valorar por criterios',
  'criteria.hint':
    'Opcional y solo para ti: valora aspectos concretos. Tu nota global se queda tal como la pongas.',
  'criteria.story': 'Historia',
  'criteria.characters': 'Personajes',
  'criteria.acting': 'Interpretación',
  'criteria.atmosphere': 'Atmósfera',
  'criteria.visuals': 'Imagen y dirección',
  'criteria.pacing': 'Ritmo y tensión',
  'criteria.sound': 'Música y sonido',
  'criteria.writing': 'Escritura y estilo',
  'criteria.world': 'Mundo y ambientación',
  'criteria.impact': 'Huella',
  'criteria.hintAuto':
    'Opcional y solo para ti: valora aspectos concretos. Una nota global vacía sigue su media automáticamente; una existente solo se sustituye tras preguntarte.',
  'criteria.auto': 'Nota global a partir de criterios',
  'criteria.autoHint':
    'La media de tus criterios se convierte en tu nota global en tu escala. Si ya tienes una, al guardar te preguntamos si quieres usar la nueva.',
  'criteria.confirm':
    '¿Usar la nueva nota global? Tus criterios dan {next}; tu nota guardada es {current}.',
  'criteria.confirmAdopt': 'Usar {next}',
  'criteria.confirmKeep': 'Mantener {current}',
  'criteria.suggestion': 'Media de {count} criterio: {value}|Media de {count} criterios: {value}',
  'criteria.adopt': 'Usar como nota global',
  'criteria.adopted': 'Coincide con tu nota global',
  'criteria.statsTitle': 'Qué marca tu nota',
  'criteria.titles': '{count} título|{count} títulos',
  'criteria.statsEmpty':
    'En el editor, en «Valorar por criterios», puntúa aspectos como la historia o la atmósfera. Aquí verás qué determina más tus notas globales.',
  'criteria.strongest': 'Tu nota global sigue sobre todo este criterio: {criterion}.',
  'criteria.noStrongest':
    'Ningún criterio determina claramente tu nota global: parece que lo valoras todo en conjunto.',
  'criteria.notEnough':
    'A partir de {count} títulos con criterio y nota global verás qué marca tu nota.',
  'criteria.barsLabel': 'Tu media por criterio',
  'criteria.link.strong': 'influye mucho',
  'criteria.link.medium': 'influye algo',
  'criteria.link.weak': 'influye poco',
};
const it: Messages = {
  'criteria.direction': 'Regia',
  'criteria.consistency': 'Coerenza',
  'criteria.narration': 'Voce narrante',
  'criteria.focus.MOVIE': 'Dai più peso alla messa in scena',
  'criteria.focus.TV': 'Dai più peso a trama e personaggi',
  'criteria.focus.BOOK': 'Dai più peso a stile e mondo',
  'criteria.focusHint': 'Se valutati, questi criteri contano doppio nel suggerimento: {criteria}.',
  'criteria.title': 'Valuta per criteri',
  'criteria.hint':
    'Facoltativo e solo per te: valuta singoli aspetti. Il tuo voto complessivo resta quello che scegli.',
  'criteria.story': 'Trama',
  'criteria.characters': 'Personaggi',
  'criteria.acting': 'Recitazione',
  'criteria.atmosphere': 'Atmosfera',
  'criteria.visuals': 'Immagine e regia',
  'criteria.pacing': 'Ritmo e tensione',
  'criteria.sound': 'Musica e sonoro',
  'criteria.writing': 'Scrittura e stile',
  'criteria.world': 'Mondo e ambientazione',
  'criteria.impact': 'Impatto',
  'criteria.hintAuto':
    'Facoltativo e solo per te: valuta singoli aspetti. Un voto complessivo vuoto segue automaticamente la loro media; uno esistente viene sostituito solo dopo conferma.',
  'criteria.auto': 'Voto complessivo dai criteri',
  'criteria.autoHint':
    'La media dei tuoi criteri diventa il tuo voto complessivo sulla tua scala. Se ne hai già uno, al salvataggio ti chiediamo se usare quello nuovo.',
  'criteria.confirm':
    'Usare il nuovo voto complessivo? Dai tuoi criteri risulta {next}, il voto salvato è {current}.',
  'criteria.confirmAdopt': 'Usa {next}',
  'criteria.confirmKeep': 'Mantieni {current}',
  'criteria.suggestion': 'Media di {count} criterio: {value}|Media di {count} criteri: {value}',
  'criteria.adopt': 'Usa come voto complessivo',
  'criteria.adopted': 'Coincide con il tuo voto complessivo',
  'criteria.statsTitle': 'Cosa determina il tuo voto',
  'criteria.titles': '{count} titolo|{count} titoli',
  'criteria.statsEmpty':
    'Nell’editor, sotto «Valuta per criteri», dai un voto ad aspetti come trama o atmosfera. Qui vedrai cosa determina di più i tuoi voti complessivi.',
  'criteria.strongest': 'Il tuo voto complessivo segue soprattutto questo criterio: {criterion}.',
  'criteria.noStrongest':
    'Nessun criterio determina chiaramente il tuo voto complessivo: sembra che tu valuti tutto insieme.',
  'criteria.notEnough':
    'Da {count} titoli con criterio e voto complessivo vedrai cosa determina il tuo voto.',
  'criteria.barsLabel': 'La tua media per criterio',
  'criteria.link.strong': 'influenza forte',
  'criteria.link.medium': 'influenza media',
  'criteria.link.weak': 'influenza scarsa',
};
export const ratingCriteriaMessages = { de, en, fr, es, it };
