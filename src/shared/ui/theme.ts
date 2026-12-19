export const THEME_COOKIE = 'theme';

export type ThemePreference = 'light' | 'dark' | 'system';

/** Parses the theme cookie; unknown values fall back to system. */
export function parseThemePreference(value: string | undefined): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return 'system';
}

/** Blocking script that applies `.dark` from the theme cookie before paint. */
export const THEME_INIT_SCRIPT = `(function(){try{var m=document.cookie.match(/(?:^|; )theme=([^;]*)/);var v=m?decodeURIComponent(m[1]):'system';var d=v==='dark'||(v!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;
