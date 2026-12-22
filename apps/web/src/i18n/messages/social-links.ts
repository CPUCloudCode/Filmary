/** Footer: icon links to the instance's public profiles (Discord, GitHub …). */
const de = {
  'footer.social': 'Taleshelf in sozialen Netzwerken',
  'footer.socialLink': 'Taleshelf auf {network}',
};
type Keys = keyof typeof de;
const en: Record<Keys, string> = {
  'footer.social': 'Taleshelf on social networks',
  'footer.socialLink': 'Taleshelf on {network}',
};
const fr: Record<Keys, string> = {
  'footer.social': 'Taleshelf sur les réseaux sociaux',
  'footer.socialLink': 'Taleshelf sur {network}',
};
const es: Record<Keys, string> = {
  'footer.social': 'Taleshelf en redes sociales',
  'footer.socialLink': 'Taleshelf en {network}',
};
const it: Record<Keys, string> = {
  'footer.social': 'Taleshelf sui social',
  'footer.socialLink': 'Taleshelf su {network}',
};
export const socialLinkMessages = { de, en, fr, es, it };
