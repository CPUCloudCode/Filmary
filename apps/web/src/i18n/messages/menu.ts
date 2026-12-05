/** Account menu groups and the team shortcuts. */
const de = {
  'menu.yours': 'Deins',
  'menu.discover': 'Entdecken & Planen',
  'menu.team': 'Team',
  'menu.changes': 'Neuigkeiten',
  'menu.moderation': 'Moderation',
  'menu.staff': 'Staff-Panel',
  'menu.support': 'Support & Ideen',
};
type Messages = Record<keyof typeof de, string>;
const en: Messages = {
  'menu.yours': 'Yours',
  'menu.discover': 'Discover & plan',
  'menu.team': 'Team',
  'menu.changes': 'What’s new',
  'menu.moderation': 'Moderation',
  'menu.staff': 'Staff panel',
  'menu.support': 'Support & ideas',
};
const fr: Messages = {
  'menu.yours': 'À toi',
  'menu.discover': 'Découvrir & planifier',
  'menu.team': 'Équipe',
  'menu.changes': 'Nouveautés',
  'menu.moderation': 'Modération',
  'menu.staff': 'Panneau staff',
  'menu.support': 'Support & idées',
};
const es: Messages = {
  'menu.yours': 'Lo tuyo',
  'menu.discover': 'Descubrir y planear',
  'menu.team': 'Equipo',
  'menu.changes': 'Novedades',
  'menu.moderation': 'Moderación',
  'menu.staff': 'Panel del equipo',
  'menu.support': 'Soporte e ideas',
};
const it: Messages = {
  'menu.yours': 'Tuoi',
  'menu.discover': 'Scopri e pianifica',
  'menu.team': 'Team',
  'menu.changes': 'Novità',
  'menu.moderation': 'Moderazione',
  'menu.staff': 'Pannello staff',
  'menu.support': 'Supporto e idee',
};
export const menuMessages = { de, en, fr, es, it };
