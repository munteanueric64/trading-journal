import { effect, signal } from '@preact/signals';

export type ThemePreference = 'system' | 'light' | 'dark';
const KEY = 'tj-theme';

function load(): ThemePreference {
  const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export const themePreference = signal<ThemePreference>(load());
/** The theme actually shown (system preference resolved). Charts re-read their colors on change. */
export const resolvedTheme = signal<'light' | 'dark'>('light');

const media =
  typeof window === 'undefined' ? undefined : window.matchMedia('(prefers-color-scheme: dark)');

function apply(): void {
  if (typeof document === 'undefined') return;
  const pref = themePreference.value;
  const dark = pref === 'dark' || (pref === 'system' && media?.matches === true);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  resolvedTheme.value = dark ? 'dark' : 'light';
}

effect(() => {
  apply();
  if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, themePreference.value);
});
media?.addEventListener('change', apply);
