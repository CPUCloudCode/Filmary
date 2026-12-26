/** Click gate for images and videos on other servers, and the setting that lifts it. */
const de = {
  'media.gateTitle': 'Externe Medien von {hosts}',
  'media.gateText': 'Lädt erst nach deinem Klick. Der Anbieter erfährt dabei deine IP-Adresse.',
  'media.gateLoad': 'Laden',
  'media.gateAlways': 'Immer laden',
  'media.gateImage': 'Bild von {host}',
  'media.gateVideo': 'Video von {host}',
  'media.gateSaved': 'Externe Medien laden jetzt immer. Ändern: Einstellungen › Privatsphäre.',
  'media.settingTitle': 'Externe Bilder und Videos',
  'media.settingText':
    'Bilder, GIFs und Videos, die Mitglieder in Bios, Beiträgen und Kommentaren verlinken, liegen auf fremden Servern. Taleshelf lädt sie erst nach deinem Klick, weil der Anbieter dabei deine IP-Adresse erfährt.',
  'media.settingLabel': 'Externe Bilder und Videos immer laden',
  'media.settingHint':
    'Gilt sofort und nur in diesem Browser. YouTube-Videos laden weiterhin erst nach einem Klick.',
};
type Keys = keyof typeof de;
const en: Record<Keys, string> = {
  'media.gateTitle': 'External media from {hosts}',
  'media.gateText': 'Loads only after your click. The provider then sees your IP address.',
  'media.gateLoad': 'Load',
  'media.gateAlways': 'Always load',
  'media.gateImage': 'Image from {host}',
  'media.gateVideo': 'Video from {host}',
  'media.gateSaved': 'External media now always load. To change this: Settings › Privacy.',
  'media.settingTitle': 'External images and videos',
  'media.settingText':
    'Images, GIFs and videos that members link in bios, posts and comments are stored on other servers. Taleshelf loads them only after your click because the provider then sees your IP address.',
  'media.settingLabel': 'Always load external images and videos',
  'media.settingHint':
    'Applies at once and only in this browser. YouTube videos still load only after a click.',
};
const fr: Record<Keys, string> = {
  'media.gateTitle': 'Médias externes de {hosts}',
  'media.gateText': 'Chargés seulement après ton clic. Le fournisseur voit alors ton adresse IP.',
  'media.gateLoad': 'Charger',
  'media.gateAlways': 'Toujours charger',
  'media.gateImage': 'Image de {host}',
  'media.gateVideo': 'Vidéo de {host}',
  'media.gateSaved':
    'Les médias externes se chargent désormais toujours. Pour changer : Paramètres › Confidentialité.',
  'media.settingTitle': 'Images et vidéos externes',
  'media.settingText':
    'Les images, GIF et vidéos que les membres lient dans leur bio, leurs publications et leurs commentaires se trouvent sur d’autres serveurs. Taleshelf ne les charge qu’après ton clic, car le fournisseur voit alors ton adresse IP.',
  'media.settingLabel': 'Toujours charger les images et vidéos externes',
  'media.settingHint':
    'S’applique aussitôt et uniquement dans ce navigateur. Les vidéos YouTube attendent toujours un clic.',
};
const es: Record<Keys, string> = {
  'media.gateTitle': 'Contenido externo de {hosts}',
  'media.gateText': 'Solo se carga tras tu clic. El proveedor ve entonces tu dirección IP.',
  'media.gateLoad': 'Cargar',
  'media.gateAlways': 'Cargar siempre',
  'media.gateImage': 'Imagen de {host}',
  'media.gateVideo': 'Vídeo de {host}',
  'media.gateSaved':
    'El contenido externo se carga ahora siempre. Para cambiarlo: Ajustes › Privacidad.',
  'media.settingTitle': 'Imágenes y vídeos externos',
  'media.settingText':
    'Las imágenes, GIF y vídeos que los miembros enlazan en biografías, publicaciones y comentarios están en otros servidores. Taleshelf solo los carga tras tu clic, porque el proveedor ve entonces tu dirección IP.',
  'media.settingLabel': 'Cargar siempre imágenes y vídeos externos',
  'media.settingHint':
    'Se aplica al momento y solo en este navegador. Los vídeos de YouTube siguen esperando un clic.',
};
const it: Record<Keys, string> = {
  'media.gateTitle': 'Contenuti esterni da {hosts}',
  'media.gateText':
    'Si caricano solo dopo il tuo clic. Il fornitore vede allora il tuo indirizzo IP.',
  'media.gateLoad': 'Carica',
  'media.gateAlways': 'Carica sempre',
  'media.gateImage': 'Immagine da {host}',
  'media.gateVideo': 'Video da {host}',
  'media.gateSaved':
    'I contenuti esterni ora si caricano sempre. Per cambiare: Impostazioni › Privacy.',
  'media.settingTitle': 'Immagini e video esterni',
  'media.settingText':
    'Immagini, GIF e video che i membri collegano in bio, post e commenti si trovano su altri server. Taleshelf li carica solo dopo il tuo clic, perché il fornitore vede allora il tuo indirizzo IP.',
  'media.settingLabel': 'Carica sempre immagini e video esterni',
  'media.settingHint':
    'Vale subito e solo in questo browser. I video di YouTube aspettano comunque un clic.',
};
export const externalMediaMessages = { de, en, fr, es, it };
