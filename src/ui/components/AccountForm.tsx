import { useState } from 'preact/hooks';
import type { NewAccount } from '../../db/repository';
import type { AccountKind, AccountStatus, Platform } from '../../domain/types';

const KINDS: { value: AccountKind; label: string }[] = [
  { value: 'prop-evaluation', label: 'Prop – evaluation' },
  { value: 'prop-funded', label: 'Prop – funded' },
  { value: 'live', label: 'Live (own money)' },
  { value: 'demo', label: 'Demo' },
  { value: 'personal', label: 'Other' },
];
const STATUSES: AccountStatus[] = ['active', 'passed', 'failed', 'closed'];
const PLATFORMS: { value: Platform; label: string }[] = [
  { value: 'motivewave', label: 'MotiveWave (Rithmic)' },
  { value: 'rithmic', label: 'Rithmic / R|Trader Pro' },
  { value: 'mt5', label: 'MetaTrader 5' },
  { value: 'other', label: 'Other' },
];
const TIMEZONES = [
  'Europe/Athens',
  'Europe/Bucharest',
  'Europe/London',
  'Europe/Berlin',
  'UTC',
  'America/New_York',
  'America/Chicago',
];

interface Props {
  initial: NewAccount;
  submitLabel: string;
  onSubmit: (account: NewAccount) => void | Promise<void>;
  onCancel?: () => void;
}

/** Create/edit form for a journal account (prop firm details, balance, commissions, timezone). */
export function AccountForm({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const [a, setA] = useState<NewAccount>(initial);
  const [commissionRows, setCommissionRows] = useState<[string, string][]>(
    Object.entries(initial.commissions).map(([root, rate]) => [root, String(rate)]),
  );
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof NewAccount>(key: K, value: NewAccount[K]) =>
    setA((prev) => ({ ...prev, [key]: value }));
  const setOptional = (key: 'firm' | 'plan' | 'sourceTimezone', value: string) =>
    setA((prev) => {
      const next = { ...prev };
      if (value.trim()) next[key] = value.trim();
      else delete next[key];
      return next;
    });

  const submit = async (e: Event) => {
    e.preventDefault();
    const commissions: Record<string, number> = {};
    for (const [root, rate] of commissionRows) {
      if (root.trim() && rate.trim() !== '' && Number.isFinite(Number(rate)))
        commissions[root.trim().toUpperCase()] = Number(rate);
    }
    setBusy(true);
    try {
      await onSubmit({ ...a, name: a.name.trim() || 'Account', commissions });
    } finally {
      setBusy(false);
    }
  };

  const isMt5 = a.platform === 'mt5';
  return (
    <form onSubmit={submit}>
      <div class="form">
        <label class="field">
          <span>Name</span>
          <input value={a.name} required onInput={(e) => set('name', e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Prop firm / broker</span>
          <input
            value={a.firm ?? ''}
            placeholder="e.g. Lucid Trading"
            onInput={(e) => setOptional('firm', e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>Plan</span>
          <input
            value={a.plan ?? ''}
            placeholder="e.g. LucidFlex 25K"
            onInput={(e) => setOptional('plan', e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>Type</span>
          <select
            value={a.kind}
            onChange={(e) => set('kind', e.currentTarget.value as AccountKind)}
          >
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Status</span>
          <select
            value={a.status}
            onChange={(e) => set('status', e.currentTarget.value as AccountStatus)}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Platform</span>
          <select
            value={a.platform}
            onChange={(e) => {
              const platform = e.currentTarget.value as Platform;
              setA((prev) => ({
                ...prev,
                platform,
                pairing: platform === 'mt5' ? 'position-id' : 'fifo-flat',
                tradingDay: platform === 'mt5' ? 'calendar' : 'cme',
                ...(platform === 'mt5' && !prev.sourceTimezone
                  ? { sourceTimezone: 'Europe/Athens' }
                  : {}),
              }));
            }}
          >
            {PLATFORMS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Starting balance</span>
          <input
            type="number"
            step="0.01"
            value={a.startingBalance}
            onInput={(e) => set('startingBalance', Number(e.currentTarget.value) || 0)}
          />
        </label>
        <label class="field">
          <span>Currency</span>
          <input
            value={a.currency}
            maxLength={3}
            onInput={(e) => set('currency', e.currentTarget.value.toUpperCase())}
          />
        </label>
        <label class="field">
          <span>Account id(s) in exports, comma separated</span>
          <input
            value={a.externalIds.join(', ')}
            onInput={(e) =>
              set(
                'externalIds',
                e.currentTarget.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
              )
            }
          />
        </label>
        {isMt5 && (
          <label class="field">
            <span>MT5 server timezone</span>
            <select
              value={a.sourceTimezone ?? 'Europe/Athens'}
              onChange={(e) => setOptional('sourceTimezone', e.currentTarget.value)}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz === 'Europe/Athens' ? 'Europe/Athens (UTC+2 / +3)' : tz}
                </option>
              ))}
            </select>
          </label>
        )}
        <label class="field">
          <span>Trading day</span>
          <select
            value={a.tradingDay}
            onChange={(e) => set('tradingDay', e.currentTarget.value as NewAccount['tradingDay'])}
          >
            <option value="cme">Futures (starts 17:00 Chicago)</option>
            <option value="calendar">Calendar day</option>
          </select>
        </label>

        {!isMt5 && (
          <div class="field wide">
            <span>Commission per side (per contract), used when the export has no commissions</span>
            {commissionRows.map(([root, rate], i) => (
              <div class="row" key={i}>
                <input
                  aria-label="Instrument root"
                  placeholder="MNQ"
                  value={root}
                  size={8}
                  onInput={(e) => {
                    const rows = [...commissionRows];
                    rows[i] = [e.currentTarget.value.toUpperCase(), rate];
                    setCommissionRows(rows);
                  }}
                />
                <input
                  aria-label="Commission per side"
                  type="number"
                  step="0.01"
                  placeholder="0.50"
                  value={rate}
                  size={8}
                  onInput={(e) => {
                    const rows = [...commissionRows];
                    rows[i] = [root, e.currentTarget.value];
                    setCommissionRows(rows);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setCommissionRows(commissionRows.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            <div>
              <button
                type="button"
                onClick={() => setCommissionRows([...commissionRows, ['', '']])}
              >
                Add instrument
              </button>
            </div>
          </div>
        )}
      </div>
      <div class="row" style={{ marginTop: '1rem' }}>
        <button type="submit" class="primary" disabled={busy}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
