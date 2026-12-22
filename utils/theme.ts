export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'tv_theme';
export const DARK_THEME_COLOR = '#181b22';
export const LIGHT_THEME_COLOR = '#ffffff';

export function getStoredTheme(): ThemeMode {
  try {
    if (typeof window === 'undefined') return 'dark';
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function applyTheme(theme: ThemeMode, persist = true): void {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  const themeColor = isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }

  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  root.style.backgroundColor = themeColor;

  if (document.body) {
    document.body.classList.toggle('dark', isDark);
    document.body.style.backgroundColor = isDark ? DARK_THEME_COLOR : '#ffffff';
    document.body.style.color = isDark ? '#f1f5f9' : '#111827';
  }

  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', themeColor);
  });

  const navBtnMeta = document.querySelector('meta[name="msapplication-navbutton-color"]');
  if (navBtnMeta) navBtnMeta.setAttribute('content', themeColor);

  const appleStatusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (appleStatusMeta) {
    appleStatusMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
  }

  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute('content', theme);
  }
}
