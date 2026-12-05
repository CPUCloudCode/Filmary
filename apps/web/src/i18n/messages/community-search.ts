/** Community home: one search for communities and posts. */
const de = {
  'forum.customAccent': 'Eigene Farbe wählen',
  'forum.customAccentHint':
    'Eigene Farbe {value} – für gute Lesbarkeit passt Filmary Text und Knöpfe im hellen und dunklen Design automatisch an.',
  'fx.search': 'Communities und Beiträge durchsuchen',
  'fx.clear': 'Suche leeren',
  'fx.communities': 'Communities',
  'fx.allResults': 'Alle Treffer im Verzeichnis',
  'fx.noCommunities': 'Keine Community passt zu „{q}“.',
  'fx.posts': 'Beiträge mit „{q}“',
  'fx.noPosts': 'Keine Beiträge mit „{q}“',
  'fx.noPostsText': 'Probier einen anderen Begriff oder schau in den Communities oben.',
  'fx.feeds': 'Beiträge',
  'fx.joined': 'Mitglied',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'forum.customAccent': 'Choose your own colour',
  'forum.customAccentHint':
    'Own colour {value} – Filmary adjusts text and buttons in light and dark mode automatically so they stay readable.',
  'fx.search': 'Search communities and posts',
  'fx.clear': 'Clear search',
  'fx.communities': 'Communities',
  'fx.allResults': 'All results in the directory',
  'fx.noCommunities': 'No community matches “{q}”.',
  'fx.posts': 'Posts with “{q}”',
  'fx.noPosts': 'No posts with “{q}”',
  'fx.noPostsText': 'Try another term or have a look at the communities above.',
  'fx.feeds': 'Posts',
  'fx.joined': 'Member',
};
const fr: Messages = {
  'forum.customAccent': 'Choisir ta propre couleur',
  'forum.customAccentHint':
    'Couleur personnalisée {value} – Filmary ajuste automatiquement texte et boutons en mode clair et sombre pour qu’ils restent lisibles.',
  'fx.search': 'Rechercher des communautés et des posts',
  'fx.clear': 'Effacer la recherche',
  'fx.communities': 'Communautés',
  'fx.allResults': 'Tous les résultats dans l’annuaire',
  'fx.noCommunities': 'Aucune communauté ne correspond à « {q} ».',
  'fx.posts': 'Posts avec « {q} »',
  'fx.noPosts': 'Aucun post avec « {q} »',
  'fx.noPostsText': 'Essaie un autre terme ou regarde les communautés ci-dessus.',
  'fx.feeds': 'Posts',
  'fx.joined': 'Membre',
};
const es: Messages = {
  'forum.customAccent': 'Elegir un color propio',
  'forum.customAccentHint':
    'Color propio {value}: Filmary ajusta automáticamente textos y botones en modo claro y oscuro para que sigan siendo legibles.',
  'fx.search': 'Buscar comunidades y publicaciones',
  'fx.clear': 'Borrar búsqueda',
  'fx.communities': 'Comunidades',
  'fx.allResults': 'Todos los resultados en el directorio',
  'fx.noCommunities': 'Ninguna comunidad coincide con «{q}».',
  'fx.posts': 'Publicaciones con «{q}»',
  'fx.noPosts': 'No hay publicaciones con «{q}»',
  'fx.noPostsText': 'Prueba otro término o echa un vistazo a las comunidades de arriba.',
  'fx.feeds': 'Publicaciones',
  'fx.joined': 'Miembro',
};
const it: Messages = {
  'forum.customAccent': 'Scegli un colore personale',
  'forum.customAccentHint':
    'Colore personale {value}: Filmary adatta automaticamente testi e pulsanti in modalità chiara e scura perché restino leggibili.',
  'fx.search': 'Cerca community e post',
  'fx.clear': 'Cancella ricerca',
  'fx.communities': 'Community',
  'fx.allResults': 'Tutti i risultati nella directory',
  'fx.noCommunities': 'Nessuna community corrisponde a «{q}».',
  'fx.posts': 'Post con «{q}»',
  'fx.noPosts': 'Nessun post con «{q}»',
  'fx.noPostsText': 'Prova un altro termine o dai un’occhiata alle community qui sopra.',
  'fx.feeds': 'Post',
  'fx.joined': 'Membro',
};
export const communitySearchMessages = { de, en, fr, es, it };
