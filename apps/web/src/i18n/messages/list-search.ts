/** Public list search. */
const de = {
  'search.kindLists': 'Listen',
  'search.listPlaceholder': 'Listen nach Name oder Beschreibung suchen',
  'search.noLists': 'Keine passenden Listen',
  'search.noPublicLists': 'Noch keine öffentlichen Listen',
  'search.listsText':
    'Hier erscheinen Listen anderer Personen, deren Profil und Listen für dich sichtbar sind.',
  'search.recentLists': 'Zuletzt geänderte Listen',
  'search.listBy': 'von {name}',
  'search.listCount': '{count} Titel|{count} Titel',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'search.kindLists': 'Lists',
  'search.listPlaceholder': 'Search lists by name or description',
  'search.noLists': 'No matching lists',
  'search.noPublicLists': 'No public lists yet',
  'search.listsText':
    'Lists of other people whose profile and lists are visible to you appear here.',
  'search.recentLists': 'Recently updated lists',
  'search.listBy': 'by {name}',
  'search.listCount': '{count} title|{count} titles',
};
const fr: Messages = {
  'search.kindLists': 'Listes',
  'search.listPlaceholder': 'Chercher des listes par nom ou description',
  'search.noLists': 'Aucune liste correspondante',
  'search.noPublicLists': 'Pas encore de listes publiques',
  'search.listsText':
    'Les listes d’autres personnes dont le profil et les listes te sont visibles apparaissent ici.',
  'search.recentLists': 'Listes modifiées récemment',
  'search.listBy': 'par {name}',
  'search.listCount': '{count} titre|{count} titres',
};
const es: Messages = {
  'search.kindLists': 'Listas',
  'search.listPlaceholder': 'Buscar listas por nombre o descripción',
  'search.noLists': 'No hay listas que coincidan',
  'search.noPublicLists': 'Aún no hay listas públicas',
  'search.listsText': 'Aquí aparecen listas de otras personas cuyo perfil y listas puedes ver.',
  'search.recentLists': 'Listas modificadas recientemente',
  'search.listBy': 'de {name}',
  'search.listCount': '{count} título|{count} títulos',
};
const it: Messages = {
  'search.kindLists': 'Liste',
  'search.listPlaceholder': 'Cerca liste per nome o descrizione',
  'search.noLists': 'Nessuna lista corrispondente',
  'search.noPublicLists': 'Ancora nessuna lista pubblica',
  'search.listsText':
    'Qui compaiono le liste di altre persone il cui profilo e le cui liste sono visibili per te.',
  'search.recentLists': 'Liste modificate di recente',
  'search.listBy': 'di {name}',
  'search.listCount': '{count} titolo|{count} titoli',
};
export const listSearchMessages = { de, en, fr, es, it };
