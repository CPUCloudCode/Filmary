/** Own colours for the profile and the media types: swatch and picker panel. */
const de = {
  'color.custom': 'Eigene Farbe',
  'color.customChoose': 'Eigene Farbe wählen',
  'color.customCurrent': 'Eigene Farbe {value} – ändern',
  'color.area': 'Sättigung und Helligkeit',
  'color.areaValue': 'Sättigung {s} %, Helligkeit {v} %',
  'color.hue': 'Farbton',
  'color.hex': 'Hex-Code',
  'color.invalidHex': 'Gib einen Hex-Code wie #7C6CFF ein.',
  'color.eyedropper': 'Farbe vom Bildschirm aufnehmen',
  'color.preview': 'Vorschau',
  'color.previewButton': 'Knopf',
  'color.previewLink': 'Link',
  'color.accentHint':
    'Text und Knöpfe passt Taleshelf im hellen und dunklen Design automatisch an, damit sie lesbar bleiben.',
  'color.typeHint':
    'Für Symbole und Balken wird die Farbe je Design leicht angepasst, damit sie gut sichtbar bleibt.',
  'color.apply': 'Übernehmen',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'color.custom': 'Own colour',
  'color.customChoose': 'Choose your own colour',
  'color.customCurrent': 'Own colour {value} – change',
  'color.area': 'Saturation and brightness',
  'color.areaValue': 'Saturation {s} %, brightness {v} %',
  'color.hue': 'Hue',
  'color.hex': 'Hex code',
  'color.invalidHex': 'Enter a hex code like #7C6CFF.',
  'color.eyedropper': 'Pick a colour from the screen',
  'color.preview': 'Preview',
  'color.previewButton': 'Button',
  'color.previewLink': 'Link',
  'color.accentHint':
    'Taleshelf adjusts text and buttons in light and dark mode automatically so they stay readable.',
  'color.typeHint':
    'For icons and bars the colour is adjusted slightly per theme so it stays clearly visible.',
  'color.apply': 'Apply',
};
const fr: Messages = {
  'color.custom': 'Couleur personnalisée',
  'color.customChoose': 'Choisir ta propre couleur',
  'color.customCurrent': 'Couleur personnalisée {value} – modifier',
  'color.area': 'Saturation et luminosité',
  'color.areaValue': 'Saturation {s} %, luminosité {v} %',
  'color.hue': 'Teinte',
  'color.hex': 'Code hexadécimal',
  'color.invalidHex': 'Saisis un code hexadécimal comme #7C6CFF.',
  'color.eyedropper': 'Prélever une couleur à l’écran',
  'color.preview': 'Aperçu',
  'color.previewButton': 'Bouton',
  'color.previewLink': 'Lien',
  'color.accentHint':
    'Taleshelf ajuste automatiquement texte et boutons en mode clair et sombre pour qu’ils restent lisibles.',
  'color.typeHint':
    'Pour les icônes et les barres, la couleur est légèrement ajustée selon le thème afin de rester bien visible.',
  'color.apply': 'Appliquer',
};
const es: Messages = {
  'color.custom': 'Color propio',
  'color.customChoose': 'Elegir un color propio',
  'color.customCurrent': 'Color propio {value}: cambiar',
  'color.area': 'Saturación y brillo',
  'color.areaValue': 'Saturación {s} %, brillo {v} %',
  'color.hue': 'Tono',
  'color.hex': 'Código hexadecimal',
  'color.invalidHex': 'Introduce un código hexadecimal como #7C6CFF.',
  'color.eyedropper': 'Tomar un color de la pantalla',
  'color.preview': 'Vista previa',
  'color.previewButton': 'Botón',
  'color.previewLink': 'Enlace',
  'color.accentHint':
    'Taleshelf ajusta automáticamente textos y botones en modo claro y oscuro para que sigan siendo legibles.',
  'color.typeHint':
    'Para iconos y barras, el color se ajusta ligeramente según el tema para que siga viéndose bien.',
  'color.apply': 'Aplicar',
};
const it: Messages = {
  'color.custom': 'Colore personale',
  'color.customChoose': 'Scegli un colore personale',
  'color.customCurrent': 'Colore personale {value}: modifica',
  'color.area': 'Saturazione e luminosità',
  'color.areaValue': 'Saturazione {s} %, luminosità {v} %',
  'color.hue': 'Tonalità',
  'color.hex': 'Codice esadecimale',
  'color.invalidHex': 'Inserisci un codice esadecimale come #7C6CFF.',
  'color.eyedropper': 'Preleva un colore dallo schermo',
  'color.preview': 'Anteprima',
  'color.previewButton': 'Pulsante',
  'color.previewLink': 'Link',
  'color.accentHint':
    'Taleshelf adatta automaticamente testi e pulsanti in modalità chiara e scura perché restino leggibili.',
  'color.typeHint':
    'Per icone e barre il colore viene leggermente adattato al tema, così resta ben visibile.',
  'color.apply': 'Applica',
};
export const colorPickerMessages = { de, en, fr, es, it };
