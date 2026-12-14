import { useState } from 'preact/hooks';
import { addLedgerEntry } from '../../db/repository';
import type { Account, LedgerEntry, LedgerKind } from '../../domain/types';
import { db } from '../db';

const KINDS: { value: LedgerKind; label: string; help: string }[] = [
  {
    value: 'balance-check',
    label: 'Balance check',
    help: 'The balance shown in your platform now. Used to verify the journal.',
  },
  {
    value: 'fee',
    label: 'Fee paid to the firm',
    help: 'Evaluation, activation, reset, data fees.',
  },
  {
    value: 'payout',
    label: 'Payout received',
    help: 'Money withdrawn from a funded account to you.',
  },
  { value: 'deposit', label: 'Deposit', help: 'Money added to the account balance.' },
  { value: 'withdrawal', label: 'Withdrawal', help: 'Money taken out of the account balance.' },
  { value: 'adjustment', label: 'Adjustment', help: 'Any other change of the balance (signed).' },
];

function localNow(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** Builds the stored ledger entry from the form values (amount entered as a positive number). */
export function ledgerEntryFrom(
  accountId: string,
  kind: LedgerKind,
  amount: number,
  time: number,
  deductedFromBalance: boolean,
  note: string,
): Omit<LedgerEntry, 'id'> {
  const abs = Math.abs(amount);
  const signed: Record<LedgerKind, number> = {
    'balance-check': amount,
    fee: -abs,
    payout: -abs,
    deposit: abs,
    withdrawal: -abs,
    adjustment: amount,
  };
  const affectsBalance = kind === 'fee' ? deductedFromBalance : kind !== 'balance-check';
  const entry: Omit<LedgerEntry, 'id'> = {
    accountId,
    time,
    kind,
    amount: signed[kind],
    affectsBalance,
  };
  if (note.trim()) entry.note = note.trim();
  return entry;
}

export function LedgerForm({ account, onDone }: { account: Account; onDone: () => void }) {
  const [kind, setKind] = useState<LedgerKind>('balance-check');
  const [amount, setAmount] = useState('');
  const [when, setWhen] = useState(localNow());
  const [deducted, setDeducted] = useState(false);
  const [note, setNote] = useState('');
  const help = KINDS.find((k) => k.value === kind)?.help;

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const value = Number(amount);
        if (!Number.isFinite(value) || amount.trim() === '') return;
        await addLedgerEntry(
          db,
          ledgerEntryFrom(account.id, kind, value, new Date(when).getTime(), deducted, note),
        );
        onDone();
      }}
    >
      <div class="form">
        <label class="field">
          <span>Type</span>
          <select value={kind} onChange={(e) => setKind(e.currentTarget.value as LedgerKind)}>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>
            {kind === 'balance-check'
              ? `Balance (${account.currency})`
              : `Amount (${account.currency})`}
          </span>
          <input
            type="number"
            step="0.01"
            required
            value={amount}
            onInput={(e) => setAmount(e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>Date</span>
          <input
            type="datetime-local"
            value={when}
            onInput={(e) => setWhen(e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>Note</span>
          <input value={note} onInput={(e) => setNote(e.currentTarget.value)} />
        </label>
        {kind === 'fee' && (
          <label class="field wide row">
            <input
              type="checkbox"
              checked={deducted}
              onChange={(e) => setDeducted(e.currentTarget.checked)}
            />
            Deducted from the account balance (leave unchecked for evaluation fees paid by card)
          </label>
        )}
      </div>
      <p class="muted small">{help}</p>
      <div class="row">
        <button type="submit" class="primary">
          Save
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
