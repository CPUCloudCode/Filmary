export const themeStorageKey = 'taleshelf-theme';

/**
 * One-time move of browser settings saved under earlier product names (`reelio-…`, `filmary-…`,
 * `filmary:…`, `filmary.…` keys) to `taleshelf…`, so the theme, accent and view choices survive.
 * Runs first, before the theme is read.
 */
export const storageRenameScript =
  "(function(){try{for(var i=localStorage.length-1;i>=0;i--){var k=localStorage.key(i);var m=k&&/^(reelio|filmary)[-:.]/.exec(k);if(m){var n='taleshelf'+k.slice(m[1].length);if(localStorage.getItem(n)===null)localStorage.setItem(n,localStorage.getItem(k));localStorage.removeItem(k);}}}catch(e){}})();";
export const themeBootScript =
  "(function(){try{var s=localStorage.getItem('" +
  themeStorageKey +
  "');var d=s==='light'||s==='dark'?s:(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');document.documentElement.dataset.theme=d;}catch(e){document.documentElement.dataset.theme='dark';}})();";
