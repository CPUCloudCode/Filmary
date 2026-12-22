import { storageRenameScript, themeBootScript } from '@taleshelf/ui/theme-boot';

export const portalAccentKey = 'taleshelf-support-accent';
export const portalBootScript =
  storageRenameScript +
  themeBootScript +
  "(function(){try{var a=localStorage.getItem('" +
  portalAccentKey +
  "');if(a&&/^[a-z]{3,10}$/.test(a))document.documentElement.dataset.accent=a;}catch(e){}})();";
