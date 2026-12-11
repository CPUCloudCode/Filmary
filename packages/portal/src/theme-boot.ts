import { storageRenameScript, themeBootScript } from '@filmary/ui/theme-boot';

export const portalAccentKey = 'filmary-support-accent';
export const portalBootScript =
  storageRenameScript +
  themeBootScript +
  "(function(){try{var a=localStorage.getItem('" +
  portalAccentKey +
  "');if(a&&/^[a-z]{3,10}$/.test(a))document.documentElement.dataset.accent=a;}catch(e){}})();";
