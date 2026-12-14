import { location, ROUTES, href } from './router';
import { AccountsPage } from './pages/AccountsPage';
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
              class={r.id === route || (r.id === 'trades' && route === 'trade') ? 'active' : ''}
            >
              {r.label}
            </a>
          ))}
        </nav>
      </header>
      <main class="container">
        {route === 'dashboard' && <DashboardPage />}
        {route === 'trades' && <TradesPage params={params} />}
        {route === 'trade' && <TradeDetailPage id={params.get('id') ?? ''} />}
        {route === 'calendar' && <CalendarPage params={params} />}
        {route === 'import' && <ImportPage />}
        {route === 'accounts' && <AccountsPage params={params} />}
        {route === 'settings' && <SettingsPage />}
      </main>
    </>
  );
}
