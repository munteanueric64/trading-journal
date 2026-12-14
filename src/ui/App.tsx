import { applyUpdate, updateAvailable } from '../pwa/register';
import { location, ROUTES, href } from './router';
import { AccountsPage } from './pages/AccountsPage';
import { AddTradePage } from './pages/AddTradePage';
import { CalendarPage } from './pages/CalendarPage';
import { DashboardPage } from './pages/DashboardPage';
import { ImportPage } from './pages/ImportPage';
import { SettingsPage } from './pages/SettingsPage';
import { TradeDetailPage } from './pages/TradeDetailPage';
import { TradesPage } from './pages/TradesPage';
import './theme';

export function App() {
  const { route, params } = location.value;
  return (
    <>
      <header class="topbar">
        <span class="brand">Trading Journal</span>
        <nav class="nav">
          {ROUTES.map((r) => (
            <a
              key={r.id}
              href={href(r.id)}
              class={
                r.id === route ||
                (r.id === 'trades' && (route === 'trade' || route === 'add-trade'))
                  ? 'active'
                  : ''
              }
            >
              {r.label}
            </a>
          ))}
        </nav>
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
    </>
  );
}
