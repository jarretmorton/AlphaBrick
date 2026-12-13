/**
 * Light, dark or system theme. The choice is kept per device; "system"
 * follows prefers-color-scheme and changes with it. index.html applies the
 * stored choice before first paint (same key and rule as here), so pages
 * never flash white in dark mode.
 */

export type ThemeMode = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'alphabrick.theme';
export const THEME_MODES: { id: ThemeMode; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];
/** Fired on window when the resolved theme changes; detail is the Theme. */
export const THEME_EVENT = 'alphabrick:theme';

/** 3D view colours per theme: background, and the colour faded parts blend toward. */
export const SCENE_COLOURS: Record<Theme, { clear: number; fadeTo: number }> = {
  light: { clear: 0xf3f4f6, fadeTo: 0xffffff },
  dark: { clear: 0x1c2027, fadeTo: 0x2b313b },
};
/** Browser chrome colour (meta theme-color), matching the top bar. */
const CHROME: Record<Theme, string> = { light: '#1f2937', dark: '#0b0d12' };

export function loadThemeMode(storage: Pick<Storage, 'getItem'> = localStorage): ThemeMode {
  const v = storage.getItem(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function saveThemeMode(mode: ThemeMode, storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  if (mode === 'system') storage.removeItem(THEME_KEY);
  else storage.setItem(THEME_KEY, mode);
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): Theme {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

const darkQuery = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

/** The theme the page shows now. */
export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Show the stored (or given) mode; tells listeners when the shown theme changes. */
export function applyTheme(mode: ThemeMode = loadThemeMode()): Theme {
  const theme = resolveTheme(mode, !!darkQuery()?.matches);
  const root = document.documentElement;
  const changed = root.dataset.theme !== theme;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', CHROME[theme]);
  if (changed) window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: theme }));
  return theme;
}

export function setThemeMode(mode: ThemeMode): Theme {
  saveThemeMode(mode);
  return applyTheme(mode);
}

/** Apply now and follow the system setting while the mode is "system". */
export function initTheme(): Theme {
  darkQuery()?.addEventListener?.('change', () => applyTheme());
  return applyTheme();
}
