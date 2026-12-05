// Server-safe constants: these scripts run in the head before React hydrates.
export const themeStorageKey = 'filmary-theme';
export const accentStorageKey = 'filmary-accent';
/** Derived theme variables of an own profile colour, so the first paint needs no colour maths. */
export const accentVarsStorageKey = 'filmary-accent-vars';
/**
 * One-time move of browser settings saved before the rename to Filmary (`reelio-…` keys), so the
 * theme, accent and view choices survive. Runs first, before the theme is read.
 */
export const storageRenameScript =
  "(function(){try{for(var i=localStorage.length-1;i>=0;i--){var k=localStorage.key(i);if(k&&/^reelio[-:]/.test(k)){var n='filmary'+k.slice(6);if(localStorage.getItem(n)===null)localStorage.setItem(n,localStorage.getItem(k));localStorage.removeItem(k);}}}catch(e){}})();";
export const themeBootScript =
  "(function(){try{var s=localStorage.getItem('" +
  themeStorageKey +
  "');var d=s==='light'||s==='dark'?s:(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');document.documentElement.dataset.theme=d;}catch(e){document.documentElement.dataset.theme='dark';}})();";
export const accentBootScript =
  "(function(){try{var r=document.documentElement,a=localStorage.getItem('" +
  accentStorageKey +
  "');if(a&&/^[a-z]{3,10}$/.test(a))r.dataset.accent=a;else if(a&&/^#[0-9a-f]{6}$/.test(a)){var v=JSON.parse(localStorage.getItem('" +
  accentVarsStorageKey +
  "')||'null');if(v){for(var k in v)if(/^--ca-[a-z]+-[dl]$/.test(k)&&/^[#a-z0-9 ./()]+$/.test(v[k]))r.style.setProperty(k,v[k]);r.dataset.accent='custom';}}}catch(e){}})();";
