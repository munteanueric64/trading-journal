import { useState } from 'preact/hooks';
import {
  DEFAULT_REMINDER_DAYS,
  isBackupDue,
  LAST_BACKUP_KEY,
  REMINDER_DAYS_KEY,
} from '../../db/backup';
import { computeBalance } from '../../domain/balance';
import { propBusinessSummary } from '../../domain/business';
import { tradeStats } from '../../domain/stats';
import type { Account, LedgerEntry } from '../../domain/types';
import type { StoredTrade } from '../../db/schema';
import { downloadBackup } from '../backup';
import { Overview } from '../components/Overview';
import { LedgerForm } from '../components/LedgerForm';
import { Sparkline } from '../components/Sparkline';
import { db, useLiveQuery } from '../db';
import { formatDateTime, formatMoney, formatNumber, formatPercent, pnlClass } from '../format';
import { href } from '../router';

export function DashboardPage() {
  const data = useLiveQuery(async () => {
    const [accounts, trades, ledger, lastBackup, reminder, annotations, instruments] =
      await Promise.all([
        db.accounts.toArray(),
        db.trades.toArray(),
        db.ledger.toArray(),
        db.settings.get(LAST_BACKUP_KEY),
        db.settings.get(REMINDER_DAYS_KEY),
        db.annotations.toArray(),
        db.instruments.toArray(),
      ]);
    const backupDue = isBackupDue(
      lastBackup?.value as number | undefined,
      (reminder?.value as number | undefined) ?? DEFAULT_REMINDER_DAYS,
      Date.now(),
      accounts.length > 0,
    );
    return {
      accounts,
      trades,
      ledger,
      annotations,
      instruments,
      backupDue,
      lastBackupAt: lastBackup?.value as number | undefined,
    };
  });
  if (!data) return null;
  const { accounts, trades, ledger, annotations, instruments, backupDue, lastBackupAt } = data;
  const active = accounts.filter((a) => !a.archived).sort((a, b) => a.name.localeCompare(b.name));

  if (active.length === 0) {
    return (
      <div class="card empty">
        <h1>Welcome</h1>
        <p>
          Start by <a href={href('import')}>importing a file</a> (MotiveWave executions or an MT5
          history report) or <a href={href('accounts', { edit: 'new' })}>creating an account</a>.
        </p>
        <p class="small">Your data stays in this browser.</p>
      </div>
    );
  }

  const business = propBusinessSummary(ledger);
  const activeIds = new Set(active.map((a) => a.id));
  const activeTrades = trades.filter((t) => activeIds.has(t.accountId));
  return (
    <>
      {backupDue && <BackupReminder lastBackupAt={lastBackupAt} />}
      <Overview
        accounts={active}
        trades={activeTrades}
        ledger={ledger}
        annotations={annotations}
        instruments={instruments}
      />
      <h2 id="account-details" class="section-title">
        Accounts
      </h2>
      {(business.fees > 0 || business.payouts > 0) && (
        <div class="card">
          <h2>Prop firms overall</h2>
          <div class="kpis">
            <Kpi label="Paid in fees" value={formatMoney(-business.fees, 'USD')} cls="loss" />
            <Kpi
              label="Payouts received"
              value={formatMoney(business.payouts, 'USD')}
              cls="profit"
            />
            <Kpi
              label="Net"
              value={formatMoney(business.net, 'USD', true)}
              cls={pnlClass(business.net)}
            />
          </div>
        </div>
      )}
      <div class="grid" style={{ marginTop: '1rem' }}>
        {active.map((a) => (
          <AccountCard
            key={a.id}
            account={a}
            trades={trades.filter((t) => t.accountId === a.id)}
            ledger={ledger.filter((e) => e.accountId === a.id)}
          />
        ))}
      </div>
    </>
  );
}

function Kpi({ label, value, cls = '' }: { label: string; value: string; cls?: string }) {
  return (
    <div class="kpi">
      <div class="label">{label}</div>
      <div class={`value ${cls}`}>{value}</div>
    </div>
  );
}

function AccountCard({
  account: a,
  trades,
  ledger,
}: {
  account: Account;
  trades: StoredTrade[];
  ledger: LedgerEntry[];
}) {
  const [recording, setRecording] = useState(false);
  const [showLedger, setShowLedger] = useState(false);
  const balance = computeBalance(a, trades, ledger);
  const stats = tradeStats(trades);
  const openTrades = trades.filter((t) => t.status === 'open').length;
  const change = balance.balance - a.startingBalance;

  return (
    <div class="card">
      <div class="row">
        <h2 style={{ margin: 0 }}>{a.name}</h2>
        <span class="badge">{a.status}</span>
        <span class="spacer" />
        <a class="small" href={href('accounts', { edit: a.id })}>
          Edit
        </a>
      </div>
      <div class="muted small">
        {[a.firm, a.plan, a.kind.replace('prop-', 'prop ')].filter(Boolean).join(' · ')}
      </div>

      <div class="kpis">
        <Kpi label="Balance" value={formatMoney(balance.balance, a.currency)} />
        <Kpi
          label="Change"
          value={`${formatMoney(change, a.currency, true)}${a.startingBalance ? ` (${formatPercent(change / a.startingBalance)})` : ''}`}
          cls={pnlClass(change)}
        />
        <Kpi label="Trades" value={String(stats.trades)} />
        <Kpi label="Win rate" value={stats.trades ? formatPercent(stats.winRate) : '—'} />
        <Kpi label="Profit factor" value={stats.trades ? formatNumber(stats.profitFactor) : '—'} />
        <Kpi
          label="Expectancy"
          value={formatMoney(stats.expectancy, a.currency)}
          cls={pnlClass(stats.expectancy)}
        />
        <Kpi
          label="Max drawdown"
          value={formatMoney(stats.maxDrawdown, a.currency)}
          cls={pnlClass(stats.maxDrawdown)}
        />
        <Kpi label="Costs" value={formatMoney(-balance.commissions, a.currency)} />
      </div>

      <Sparkline values={stats.equity.map((p) => p.equity)} />

      {balance.lastCheck && (
        <div
          class={`small ${Math.abs(balance.lastCheck.difference) <= 0.05 ? 'muted' : 'notice'}`}
          style={{ marginTop: '0.5rem' }}
        >
          Balance check {formatDateTime(balance.lastCheck.time)}: platform{' '}
          {formatMoney(balance.lastCheck.actual, a.currency)}, journal{' '}
          {formatMoney(balance.lastCheck.computed, a.currency)} → difference{' '}
          <strong>{formatMoney(balance.lastCheck.difference, a.currency, true)}</strong>
          {Math.abs(balance.lastCheck.difference) > 0.05 &&
            ' (missing trades, wrong commissions or fees not recorded?)'}
        </div>
      )}
      {balance.tradesWithoutPnl > 0 && (
        <div class="notice small">
          {balance.tradesWithoutPnl} trades have no P&L: add their instrument in Settings →
          Instruments.
        </div>
      )}
      {openTrades > 0 && (
        <div class="muted small">{openTrades} open position(s) not included in the statistics.</div>
      )}

      <div class="row" style={{ marginTop: '0.75rem' }}>
        <a class="btn" href={href('trades', { account: a.id })}>
          Trades
        </a>
        <button onClick={() => setRecording(!recording)}>Record fee / payout / balance</button>
        {ledger.length > 0 && (
          <button onClick={() => setShowLedger(!showLedger)}>Ledger ({ledger.length})</button>
        )}
      </div>
      {recording && (
        <div style={{ marginTop: '0.75rem' }}>
          <LedgerForm account={a} onDone={() => setRecording(false)} />
        </div>
      )}
      {showLedger && <LedgerTable account={a} ledger={ledger} />}
    </div>
  );
}

const KIND_LABEL: Record<LedgerEntry['kind'], string> = {
  'balance-check': 'Balance check',
  fee: 'Fee',
  payout: 'Payout',
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  adjustment: 'Adjustment',
};

function LedgerTable({ account, ledger }: { account: Account; ledger: LedgerEntry[] }) {
  const rows = [...ledger].sort((a, b) => b.time - a.time);
  return (
    <div class="table-wrap" style={{ marginTop: '0.75rem' }}>
      <table class="data">
        <tbody>
          {rows.map((e) => (
            <tr key={e.id}>
              <td>{formatDateTime(e.time)}</td>
              <td>{KIND_LABEL[e.kind]}</td>
              <td class={`num ${e.kind === 'balance-check' ? '' : pnlClass(e.amount)}`}>
                {formatMoney(e.amount, account.currency)}
              </td>
              <td class="muted small">
                {e.kind === 'fee' && !e.affectsBalance ? 'paid outside the account' : ''}
                {e.note ? ` ${e.note}` : ''}
              </td>
              <td>
                {!e.batchId && (
                  <button class="danger" onClick={() => db.ledger.delete(e.id)}>
                    Delete
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BackupReminder({ lastBackupAt }: { lastBackupAt: number | undefined }) {
  const [busy, setBusy] = useState(false);
  return (
    <div class="notice info row">
      <span>
        {lastBackupAt ? `Last backup ${formatDateTime(lastBackupAt)}.` : 'You have no backup yet.'}{' '}
        Your journal exists only in this browser.
      </span>
      <span class="spacer" />
      <button
        class="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await downloadBackup();
          } finally {
            setBusy(false);
          }
        }}
      >
        Download backup
      </button>
      <a href={href('settings')}>Settings</a>
    </div>
  );
}
