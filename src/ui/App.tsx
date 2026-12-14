import { useEffect, useState } from 'preact/hooks';
import { applyUpdate, updateAvailable } from '../pwa/register';
import { Icon, type IconName } from './icons';
import { AccountsPage } from './pages/AccountsPage';
import { AddTradePage } from './pages/AddTradePage';
import { CalendarPage } from './pages/CalendarPage';
import { DashboardPage } from './pages/DashboardPage';
import { ImportPage } from './pages/ImportPage';
import { SettingsPage } from './pages/SettingsPage';
import { TradeDetailPage } from './pages/TradeDetailPage';
import { TradesPage } from './pages/TradesPage';
import { href, location, ROUTES, type Route } from './router';
import { resolvedTheme, themePreference } from './theme';

const ICONS: Record<string, IconName> = {
  dashboard: 'dashboard',
  trades: 'trades',
  calendar: 'calendar',
  import: 'import',
  accounts: 'accounts',
  settings: 'settings',
};

/** The nav entry that is highlighted for a route (detail pages belong to the trade log). */
function navRoute(route: Route): Route {
  return route === 'trade' || route === 'add-trade' ? 'trades' : route;
}

export function App() {
  const { route, params } = location.value;
  const [menuOpen, setMenuOpen] = useState(false);
  const active = navRoute(route);
  const dark = resolvedTheme.value === 'dark';

  // Close the mobile menu after navigating.
  useEffect(() => setMenuOpen(false), [route, params.toString()]);

  return (
    <div class={`shell${menuOpen ? ' menu-open' : ''}`}>
      <aside class="sidebar" aria-label="Main">
        <a class="brand" href={href('dashboard')}>
          <span class="logo">
            <Icon name="logo" size={18} />
          </span>
          Trading Journal
        </a>
        <a class="btn primary add-trade" href={href('add-trade')}>
          <Icon name="plus" size={16} /> Add trade
        </a>
        <nav class="side-nav">
          {ROUTES.map((r) => (
            <a
              key={r.id}
              href={href(r.id)}
              class={r.id === active ? 'active' : ''}
              aria-current={r.id === active ? 'page' : undefined}
            >
              <Icon name={ICONS[r.id] ?? 'dashboard'} />
              {r.label}
            </a>
          ))}
        </nav>
        <div class="side-foot">
          <button
            type="button"
            class="theme-toggle"
            onClick={() => (themePreference.value = dark ? 'light' : 'dark')}
          >
            <Icon name={dark ? 'sun' : 'moon'} size={16} />
            {dark ? 'Light mode' : 'Dark mode'}
          </button>
          <p class="private">
            <span class="dot" aria-hidden="true" /> Saved privately in this browser
          </p>
        </div>
      </aside>
      <div class="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      <div class="main">
        <header class="mobile-bar">
          <button
            type="button"
            class="icon-button"
            aria-label="Menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <Icon name="menu" size={20} />
          </button>
          <a class="mobile-title" href={href('dashboard')}>
            Trading Journal
          </a>
        </header>
        {updateAvailable.value && (
          <div class="update-bar" role="status">
            A new version of the journal is available.
            <button class="primary" onClick={applyUpdate}>
              Reload
            </button>
          </div>
        )}
        <main class="container">
          {route === 'dashboard' && <DashboardPage />}
          {route === 'trades' && <TradesPage params={params} />}
          {route === 'trade' && <TradeDetailPage id={params.get('id') ?? ''} />}
          {route === 'add-trade' && <AddTradePage params={params} />}
          {route === 'calendar' && <CalendarPage params={params} />}
          {route === 'import' && <ImportPage />}
          {route === 'accounts' && <AccountsPage params={params} />}
          {route === 'settings' && <SettingsPage />}
        </main>
      </div>
    </div>
  );
}
