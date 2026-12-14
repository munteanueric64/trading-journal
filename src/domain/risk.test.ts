import { describe, expect, it } from 'vitest';
import type { Trade } from './pairing';
import { tradeRisk } from './risk';
import type { InstrumentSpec } from './types';

const ES: InstrumentSpec = {
  root: 'ES',
  name: 'E-mini S&P',
  pointValue: 50,
  tickSize: 0.25,
  currency: 'USD',
};
const MNQ: InstrumentSpec = {
  root: 'MNQ',
  name: 'Micro NQ',
  pointValue: 2,
  tickSize: 0.25,
  currency: 'USD',
};

const trade = (extra: Partial<Trade>): Trade => ({
  id: 't',
  accountId: 'a',
  symbol: 'ESZ6',
  root: 'ES',
  direction: 'long',
  status: 'closed',
  openTime: 0,
  closeTime: 1,
  entryQty: 2,
  exitQty: 2,
  maxPosition: 2,
  avgEntry: 5000,
  points: 7.5,
  grossPnl: 750,
  commissions: 7,
  fees: 0,
  swap: 0,
  netPnl: 743,
  brokerPnl: false,
  executions: [],
  ...extra,
});

describe('tradeRisk', () => {
  it('uses the initial stop with the largest position and the point value', () => {
    // (5000 − 4995) × 2 contracts × $50 = $500 at risk; 743 / 500 = 1.486 R.
    expect(tradeRisk(trade({}), { initialStop: 4995 }, ES)).toEqual({
      risk: 500,
      r: 1.486,
      source: 'stop',
    });
  });

  it('handles shorts', () => {
    // Short MNQ at 20000, stop 20010: 10 points × 1 × $2 = $20; −22 / 20 = −1.1 R.
    const t = trade({
      root: 'MNQ',
      direction: 'short',
      avgEntry: 20000,
      maxPosition: 1,
      netPnl: -22,
    });
    expect(tradeRisk(t, { initialStop: 20010 }, MNQ)).toMatchObject({ risk: 20, r: -1.1 });
  });

  it('falls back to the stop reported by the source', () => {
    expect(tradeRisk(trade({ initialStop: 4990 }), undefined, ES).risk).toBe(1000);
  });

  it('prefers the annotation stop over the reported one', () => {
    expect(tradeRisk(trade({ initialStop: 4990 }), { initialStop: 4995 }, ES).risk).toBe(500);
  });

  it('prefers an explicit risk amount (MT5 / CFD trades)', () => {
    const mt5 = trade({ brokerPnl: true, netPnl: 45 });
    expect(tradeRisk(mt5, { riskAmount: 30, initialStop: 1 }, undefined)).toEqual({
      risk: 30,
      r: 1.5,
      source: 'amount',
    });
  });

  it('gives no risk for a stop on the wrong side, without a spec, or for broker-priced trades', () => {
    expect(tradeRisk(trade({}), { initialStop: 5001 }, ES).source).toBe('none');
    expect(tradeRisk(trade({}), { initialStop: 4995 }, undefined).source).toBe('none');
    expect(tradeRisk(trade({ brokerPnl: true }), { initialStop: 4995 }, ES).source).toBe('none');
    expect(tradeRisk(trade({}), {}, ES).source).toBe('none');
  });

  it('keeps the risk but no R while the trade has no P&L', () => {
    expect(tradeRisk(trade({ netPnl: null }), { initialStop: 4995 }, ES)).toEqual({
      risk: 500,
      source: 'stop',
    });
  });
});
