export const THEME_KEY = 'mm-theme';
export type ThemeMode = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';
export const THEME_MODES: ThemeMode[] = ['light', 'dark', 'system'];
export const THEME_LABELS: Record<ThemeMode, string> = {
  light: '라이트',
  dark: '다크',
  system: '시스템',
};
const DARK_QUERY = '(prefers-color-scheme: dark)';
const CHANGE_EVENT = 'mm-theme-change';

export function readMode(value: string | null | undefined): ThemeMode {
  return THEME_MODES.includes(value as ThemeMode) ? (value as ThemeMode) : 'system';
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): Theme {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

function storedMode(): ThemeMode {
  try {
    return readMode(localStorage.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

function setDocumentTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

/** Re-applies the stored preference (e.g. after React's dev remount resets <html>). */
export function syncDocumentTheme() {
  setDocumentTheme(resolveTheme(storedMode(), matchMedia(DARK_QUERY).matches));
}

export function applyMode(mode: ThemeMode) {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    /* private mode: still apply for this page */
  }
  setDocumentTheme(resolveTheme(mode, matchMedia(DARK_QUERY).matches));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** useSyncExternalStore source shared by every toggle instance. */
export function subscribeMode(onChange: () => void) {
  const media = matchMedia(DARK_QUERY);
  const onSystem = () => {
    if (storedMode() === 'system') syncDocumentTheme();
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onSystem);
  media.addEventListener('change', onSystem);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onSystem);
    media.removeEventListener('change', onSystem);
  };
}
export const getModeSnapshot = storedMode;
export const getServerModeSnapshot = (): ThemeMode => 'system';

/** Runs synchronously in <head> before first paint; must stay dependency-free ES5. */
export const THEME_SCRIPT = `(function(){try{var m=localStorage.getItem(${JSON.stringify(
  THEME_KEY,
)});if(m!=='light'&&m!=='dark')m=matchMedia(${JSON.stringify(
  DARK_QUERY,
)}).matches?'dark':'light';var r=document.documentElement;r.setAttribute('data-theme',m);r.style.colorScheme=m}catch(e){}})()`;
