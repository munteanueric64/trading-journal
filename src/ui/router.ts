import { signal } from '@preact/signals';

export type Route =
  'dashboard' | 'trades' | 'trade' | 'add-trade' | 'calendar' | 'import' | 'accounts' | 'settings';
/** Routes reachable by URL but not listed in the navigation bar. */
const HIDDEN_ROUTES: readonly Route[] = ['trade', 'add-trade'];
/** Routes shown in the navigation bar. */
export const ROUTES: readonly { id: Route; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'trades', label: 'Trade log' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'import', label: 'Import' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'settings', label: 'Settings' },
];

/** Parses `#/trades?account=abc` into a route and its query parameters. */
export function parseHash(hash: string): { route: Route; params: URLSearchParams } {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const route =
    HIDDEN_ROUTES.includes(path as Route) || ROUTES.some((r) => r.id === path)
      ? (path as Route)
      : 'dashboard';
  return { route, params: new URLSearchParams(query) };
}

export const location = signal(
  parseHash(typeof window === 'undefined' ? '' : window.location.hash),
);

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    location.value = parseHash(window.location.hash);
  });
}

export function href(route: Route, params?: Record<string, string>): string {
  const query = params ? new URLSearchParams(params).toString() : '';
  return `#/${route}${query ? `?${query}` : ''}`;
}

export function navigate(route: Route, params?: Record<string, string>): void {
  window.location.hash = href(route, params);
}
