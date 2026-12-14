import { describe, expect, it } from 'vitest';
import { DEFAULT_INSTRUMENTS, buildSpecIndex } from './instruments';
import { pairFills, type PairingOptions } from './pairing';
import type { Fill, Side } from './types';

const specs = buildSpecIndex(DEFAULT_INSTRUMENTS);
const FIFO: PairingOptions = { strategy: 'fifo-flat', specs };
const BY_POSITION: PairingOptions = { strategy: 'position-id', specs };

let seq = 0;
function fill(
  side: Side,
  qty: number,
  price: number,
  time: string,
  extra: Partial<Fill> & { symbol?: string; root?: string } = {},
): Fill {
  seq += 1;
  const symbol = extra.symbol ?? 'MESZ6';
  return {
    id: extra.id ?? `f${seq}`,
    accountId: 'acc1',
    source: 'motivewave-csv',
    externalId: extra.externalId ?? `${seq}`,
    symbol,
    root: extra.root ?? symbol.replace(/[FGHJKMNQUVXZ]\d+$/, ''),
    side,
    qty,
    price,
    time: Date.parse(time),
    commission: 0,
    commissionReported: true,
    fees: 0,
    seq,
    ...extra,
  };
}

describe('pairFills – fifo-flat', () => {
  it('builds a simple long round trip (ES +0.5 pt = 25 USD)', () => {
    const { trades, warnings } = pairFills(
      [
        fill('buy', 1, 7589.25, '2026-09-15T15:39:18.876Z', { symbol: 'ESU6' }),
        fill('sell', 1, 7589.75, '2026-09-15T15:40:43.285Z', { symbol: 'ESU6' }),
      ],
      FIFO,
    );
    expect(warnings).toEqual([]);
    expect(trades).toHaveLength(1);
    const t = trades[0]!;
    expect(t).toMatchObject({
      direction: 'long',
      status: 'closed',
      entryQty: 1,
      exitQty: 1,
      maxPosition: 1,
      avgEntry: 7589.25,
      avgExit: 7589.75,
      points: 0.5,
      grossPnl: 25,
      netPnl: 25,
      brokerPnl: false,
    });
    expect(t.closeTime).toBe(Date.parse('2026-09-15T15:40:43.285Z'));
  });

  it('builds a short MNQ trade', () => {
    const { trades } = pairFills(
      [
        fill('sell', 1, 29541.75, '2026-10-22T12:12:10Z', { symbol: 'MNQZ6' }),
        fill('buy', 1, 29528.75, '2026-10-22T12:14:52Z', { symbol: 'MNQZ6' }),
      ],
      FIFO,
    );
    expect(trades[0]).toMatchObject({ direction: 'short', points: 13, grossPnl: 26 });
  });

  it('handles scale-in with a single exit', () => {
    const { trades } = pairFills(
      [
        fill('buy', 1, 7724.5, '2026-09-29T18:02:52Z'),
        fill('buy', 1, 7722.75, '2026-09-29T18:03:16Z'),
        fill('sell', 2, 7723.5, '2026-09-29T18:04:12Z'),
      ],
      FIFO,
    );
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({
      entryQty: 2,
      maxPosition: 2,
      avgEntry: 7723.625,
      grossPnl: -1.25,
      points: -0.125,
    });
  });

  it('handles scale-out', () => {
    const { trades } = pairFills(
      [
        fill('buy', 2, 7254.25, '2026-12-09T14:16:55Z'),
        fill('sell', 1, 7256, '2026-12-09T14:17:30Z'),
        fill('sell', 1, 7258, '2026-12-09T14:18:30Z'),
      ],
      FIFO,
    );
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({
      exitQty: 2,
      avgExit: 7257,
      grossPnl: 27.5,
      status: 'closed',
    });
  });

  it('splits a reversal fill into a close and a new trade', () => {
    const { trades } = pairFills(
      [
        fill('buy', 2, 100, '2026-12-09T14:00:00Z', { id: 'a', commission: 1 }),
        fill('sell', 3, 101, '2026-12-09T14:01:00Z', { id: 'b', commission: 1.5 }),
        fill('buy', 1, 99, '2026-12-09T14:02:00Z', { id: 'c', commission: 0.5 }),
      ],
      FIFO,
    );
    expect(trades).toHaveLength(2);
    const [first, second] = trades;
    expect(first).toMatchObject({
      id: 'a',
      direction: 'long',
      status: 'closed',
      exitQty: 2,
      grossPnl: 10, // 2 × 1 pt × 5
      commissions: 2, // 1 + 2/3 of 1.5
    });
    expect(second).toMatchObject({
      id: 'b:r',
      direction: 'short',
      status: 'closed',
      entryQty: 1,
      avgEntry: 101,
      grossPnl: 10, // 1 × 2 pt × 5
      commissions: 1, // 1/3 of 1.5 + 0.5
    });
    expect(first!.executions.map((e) => [e.fillId, e.role, e.qty])).toEqual([
      ['a', 'open', 2],
      ['b', 'close', 2],
    ]);
    expect(second!.executions.map((e) => [e.fillId, e.role, e.qty])).toEqual([
      ['b', 'open', 1],
      ['c', 'close', 1],
    ]);
  });

  it('orders by time, then by file order for identical timestamps', () => {
    const t = '2026-11-24T19:17:25.857Z';
    const fills = [
      fill('sell', 3, 26331.5, '2026-11-24T19:17:29.217Z', { symbol: 'MNQZ6' }),
      fill('buy', 2, 26332.75, t, { symbol: 'MNQZ6' }),
      fill('buy', 1, 26331.25, t, { symbol: 'MNQZ6' }),
    ];
    const { trades } = pairFills(fills, FIFO);
    expect(trades).toHaveLength(1);
    expect(trades[0]!.executions.map((e) => e.qty)).toEqual([2, 1, 3]);
    expect(trades[0]!.grossPnl).toBe(-4.5); // (26331.5×3 − 26332.75×2 − 26331.25) = −2.25 pt × 2
  });

  it('keeps symbols separate when trades interleave', () => {
    const { trades } = pairFills(
      [
        fill('buy', 1, 7414.75, '2026-11-19T14:37:59Z'),
        fill('sell', 1, 27692.25, '2026-11-19T14:39:46Z', { symbol: 'MNQZ6' }),
        fill('sell', 1, 7393.75, '2026-11-19T14:40:07Z'),
        fill('buy', 1, 27683.5, '2026-11-19T14:40:52Z', { symbol: 'MNQZ6' }),
      ],
      FIFO,
    );
    expect(trades.map((t) => [t.root, t.direction, t.grossPnl])).toEqual([
      ['MES', 'long', -105],
      ['MNQ', 'short', 17.5],
    ]);
  });

  it('keeps accounts separate', () => {
    const { trades } = pairFills(
      [
        fill('buy', 1, 100, '2026-12-01T15:00:00Z'),
        fill('sell', 1, 101, '2026-12-01T15:01:00Z', { accountId: 'acc2' }),
      ],
      FIFO,
    );
    expect(trades).toHaveLength(2);
    expect(trades.every((t) => t.status === 'open')).toBe(true);
  });

  it('reports an open trade with realized partial P&L', () => {
    const { trades } = pairFills(
      [fill('buy', 2, 100, '2026-12-01T15:00:00Z'), fill('sell', 1, 102, '2026-12-01T15:01:00Z')],
      FIFO,
    );
    expect(trades[0]).toMatchObject({ status: 'open', exitQty: 1, grossPnl: 10 });
    expect(trades[0]!.closeTime).toBeUndefined();
  });

  it('subtracts commissions and fees from net P&L', () => {
    const { trades } = pairFills(
      [
        fill('buy', 1, 100, '2026-12-01T15:00:00Z', { commission: 0.62, fees: 0.1 }),
        fill('sell', 1, 101, '2026-12-01T15:01:00Z', { commission: 0.62, fees: 0.1 }),
      ],
      FIFO,
    );
    expect(trades[0]).toMatchObject({ grossPnl: 5, commissions: 1.24, fees: 0.2, netPnl: 3.56 });
  });

  it('returns null P&L and one warning for an unknown instrument', () => {
    const { trades, warnings } = pairFills(
      [
        fill('buy', 1, 10, '2026-12-01T15:00:00Z', { symbol: 'XYZZ6', root: 'XYZ' }),
        fill('sell', 1, 11, '2026-12-01T15:01:00Z', { symbol: 'XYZZ6', root: 'XYZ' }),
        fill('buy', 1, 10, '2026-12-01T15:02:00Z', { symbol: 'XYZZ6', root: 'XYZ' }),
        fill('sell', 1, 11, '2026-12-01T15:03:00Z', { symbol: 'XYZZ6', root: 'XYZ' }),
      ],
      FIFO,
    );
    expect(trades.map((t) => t.grossPnl)).toEqual([null, null]);
    expect(trades.map((t) => t.points)).toEqual([1, 1]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.code).toBe('unknown-instrument');
  });

  it('handles fractional lot sizes without float drift', () => {
    const { trades } = pairFills(
      [
        fill('buy', 0.1, 1.1, '2026-12-01T15:00:00Z', { symbol: 'EURUSD', brokerProfit: 0 }),
        fill('buy', 0.2, 1.1, '2026-12-01T15:01:00Z', { symbol: 'EURUSD', brokerProfit: 0 }),
        fill('sell', 0.3, 1.101, '2026-12-01T15:02:00Z', { symbol: 'EURUSD', brokerProfit: 30 }),
      ],
      FIFO,
    );
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({
      status: 'closed',
      entryQty: 0.3,
      grossPnl: 30,
      brokerPnl: true,
    });
  });
});

describe('pairFills – position-id (MT5 hedging)', () => {
  const mt5 = (
    side: Side,
    qty: number,
    price: number,
    time: string,
    positionId: string,
    extra: Partial<Fill> = {},
  ) =>
    fill(side, qty, price, time, { symbol: 'EURUSD', source: 'mt5-report', positionId, ...extra });

  it('keeps concurrent positions on the same symbol separate and uses broker profit', () => {
    const { trades, warnings } = pairFills(
      [
        mt5('sell', 0.5, 1.1361, '2026-09-28T14:06:32Z', 'P1', { commission: 2, brokerProfit: 0 }),
        mt5('sell', 0.5, 1.13684, '2026-09-28T14:31:02Z', 'P2', { commission: 2, brokerProfit: 0 }),
        mt5('buy', 0.5, 1.13648, '2026-09-28T14:36:46Z', 'P1', { brokerProfit: -19 }),
        mt5('buy', 0.5, 1.13648, '2026-09-28T14:36:46Z', 'P2', { brokerProfit: 18 }),
      ],
      BY_POSITION,
    );
    expect(warnings).toEqual([]);
    expect(trades.map((t) => [t.direction, t.status, t.grossPnl, t.netPnl, t.brokerPnl])).toEqual([
      ['short', 'closed', -19, -21, true],
      ['short', 'closed', 18, 16, true],
    ]);
  });

  it('includes swap in net P&L', () => {
    const { trades } = pairFills(
      [
        mt5('buy', 0.01, 30542.03, '2026-06-02T13:59:42Z', 'P3', {
          symbol: 'NAS100',
          brokerProfit: 0,
        }),
        mt5('sell', 0.01, 30629.13, '2026-06-03T06:18:13Z', 'P3', {
          symbol: 'NAS100',
          brokerProfit: 0.87,
          swap: -0.04,
        }),
      ],
      BY_POSITION,
    );
    expect(trades[0]).toMatchObject({ grossPnl: 0.87, swap: -0.04, netPnl: 0.83 });
  });

  it('keeps the initial stop of the first entry', () => {
    const { trades } = pairFills(
      [
        mt5('buy', 0.3, 1.11789, '2026-10-07T13:17:28Z', 'P4', {
          stopLoss: 1.116,
          brokerProfit: 0,
        }),
        mt5('sell', 0.3, 1.11969, '2026-10-07T15:13:14Z', 'P4', { brokerProfit: 54 }),
      ],
      BY_POSITION,
    );
    expect(trades[0]!.initialStop).toBe(1.116);
  });

  it('falls back to FIFO with a warning when a fill has no position id', () => {
    const { trades, warnings } = pairFills(
      [fill('buy', 1, 100, '2026-12-01T15:00:00Z'), fill('sell', 1, 101, '2026-12-01T15:01:00Z')],
      BY_POSITION,
    );
    expect(trades).toHaveLength(1);
    expect(warnings.map((w) => w.code)).toEqual(['missing-position-id', 'missing-position-id']);
  });

  it('warns when a position is closed for more than its open quantity', () => {
    const { warnings } = pairFills(
      [
        mt5('buy', 0.1, 1.1, '2026-12-01T15:00:00Z', 'P5', { brokerProfit: 0 }),
        mt5('sell', 0.2, 1.1, '2026-12-01T15:01:00Z', 'P5', { brokerProfit: 0 }),
      ],
      BY_POSITION,
    );
    expect(warnings.map((w) => w.code)).toContain('position-overclosed');
  });
});

describe('pairFills – invariants on random sequences', () => {
  // Deterministic PRNG (mulberry32) so failures are reproducible.
  function rng(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('total realized P&L equals cash flow when the position ends flat', () => {
    for (let run = 0; run < 200; run++) {
      const rand = rng(run + 1);
      const fills: Fill[] = [];
      let position = 0;
      let price = 7000;
      const base = Date.parse('2026-12-01T15:00:00Z');
      const steps = 2 + Math.floor(rand() * 30);
      for (let i = 0; i < steps; i++) {
        const qty = 1 + Math.floor(rand() * 4);
        const side: Side = rand() < 0.5 ? 'buy' : 'sell';
        price += Math.round((rand() - 0.5) * 40) / 4;
        fills.push(fill(side, qty, price, new Date(base + i * 1000).toISOString()));
        position += side === 'buy' ? qty : -qty;
      }
      if (position !== 0) {
        fills.push(
          fill(
            position > 0 ? 'sell' : 'buy',
            Math.abs(position),
            price,
            new Date(base + steps * 1000).toISOString(),
          ),
        );
      }
      const cashFlow = fills.reduce(
        (a, f) => a + (f.side === 'sell' ? 1 : -1) * f.qty * f.price * 5,
        0,
      );
      const { trades } = pairFills(fills, FIFO);

      expect(trades.every((t) => t.status === 'closed')).toBe(true);
      const total = trades.reduce((a, t) => a + (t.grossPnl ?? 0), 0);
      expect(total).toBeCloseTo(cashFlow, 6);
      const executedQty = trades.reduce((a, t) => a + t.entryQty + t.exitQty, 0);
      expect(executedQty).toBe(fills.reduce((a, f) => a + f.qty, 0));
    }
  });
});
