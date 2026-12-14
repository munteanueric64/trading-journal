import { useState } from 'preact/hooks';
import type { NewAccount } from '../../app/records';
import type { Account } from '../../domain/types';
import { AccountForm } from '../components/AccountForm';
import { byName, call, list } from '../api';
import { useLiveQuery } from '../db';
import { formatMoney } from '../format';
import { navigate } from '../router';

export const EMPTY_ACCOUNT: NewAccount = {
  name: '',
  platform: 'motivewave',
  kind: 'prop-evaluation',
  status: 'active',
  currency: 'USD',
  startingBalance: 0,
  pairing: 'fifo-flat',
  externalIds: [],
  commissions: {},
  tradingDay: 'cme',
};

function toNewAccount(a: Account): NewAccount {
  const { id: _id, createdAt: _createdAt, ...rest } = a;
  return rest;
}

export function AccountsPage({ params }: { params: URLSearchParams }) {
  const accounts = useLiveQuery(() => list('accounts').then(byName));
  const counts = useLiveQuery(async () => {
    const map = new Map<string, number>();
    for (const t of await list('trades')) map.set(t.accountId, (map.get(t.accountId) ?? 0) + 1);
    return map;
  });
  const editId = params.get('edit');
  const [message, setMessage] = useState('');

  if (!accounts) return null;
  const editing = editId === 'new' ? 'new' : accounts.find((a) => a.id === editId);

  if (editing) {
    return (
      <div class="card">
        <h1>{editing === 'new' ? 'New account' : `Edit ${editing.name}`}</h1>
        <AccountForm
          initial={editing === 'new' ? EMPTY_ACCOUNT : toNewAccount(editing)}
          submitLabel={editing === 'new' ? 'Create account' : 'Save'}
          onCancel={() => navigate('accounts')}
          onSubmit={async (acc) => {
            if (editing === 'new') await call('createAccount', acc);
            else await call('updateAccount', editing.id, acc);
            setMessage(`Saved ${acc.name}`);
            navigate('accounts');
          }}
        />
      </div>
    );
  }

  return (
    <>
      <div class="row">
        <h1>Accounts</h1>
        <span class="spacer" />
        <button class="primary" onClick={() => navigate('accounts', { edit: 'new' })}>
          New account
        </button>
      </div>
      {message && <div class="notice">{message}</div>}
      {accounts.length === 0 ? (
        <div class="card empty">
          No accounts yet. Create one, or import a file and the account is created from it.
        </div>
      ) : (
        <div class="card table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Firm / plan</th>
                <th>Type</th>
                <th>Status</th>
                <th>Platform</th>
                <th class="num">Starting balance</th>
                <th class="num">Trades</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{[a.firm, a.plan].filter(Boolean).join(' · ') || '—'}</td>
                  <td>{a.kind}</td>
                  <td>
                    <span class="badge">{a.status}</span>
                  </td>
                  <td>{a.platform}</td>
                  <td class="num">{formatMoney(a.startingBalance, a.currency)}</td>
                  <td class="num">{counts?.get(a.id) ?? 0}</td>
                  <td class="row">
                    <button onClick={() => navigate('accounts', { edit: a.id })}>Edit</button>
                    <button
                      class="danger"
                      onClick={async () => {
                        if (
                          !confirm(
                            `Delete "${a.name}" with all its trades, notes and ledger? This cannot be undone.`,
                          )
                        )
                          return;
                        await call('deleteAccount', a.id);
                        setMessage(`Deleted ${a.name}`);
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
