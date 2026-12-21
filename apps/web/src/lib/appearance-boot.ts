export { storageRenameScript, themeBootScript } from '@taleshelf/ui/theme-boot';

export const accentStorageKey = 'taleshelf-accent';
/** Derived theme variables of an own profile colour, so the first paint needs no colour maths. */
export const accentVarsStorageKey = 'taleshelf-accent-vars';
export const accentBootScript =
  "(function(){try{var r=document.documentElement,a=localStorage.getItem('" +
  accentStorageKey +
  "');if(a&&/^[a-z]{3,10}$/.test(a))r.dataset.accent=a;else if(a&&/^#[0-9a-f]{6}$/.test(a)){var v=JSON.parse(localStorage.getItem('" +
  accentVarsStorageKey +
  "')||'null');if(v){for(var k in v)if(/^--ca-[a-z]+-[dl]$/.test(k)&&/^[#a-z0-9 ./()]+$/.test(v[k]))r.style.setProperty(k,v[k]);r.dataset.accent='custom';}}}catch(e){}})();";
