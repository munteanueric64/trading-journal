import type { Trade } from './pairing';
import { riskFromStop, rMultiple } from './pnl';
import type { InstrumentSpec, TradeAnnotation } from './types';

export interface TradeRisk {
  /** Initial risk in account currency, when it can be determined. */
  risk?: number;
  /** Net P&L divided by the initial risk. */
  r?: number;
  source: 'amount' | 'stop' | 'none';
}

type RiskInputs = Pick<TradeAnnotation, 'initialStop' | 'riskAmount'>;

/**
 * Initial risk and R-multiple of a trade.
 *
 * Priority: the annotation's risk amount, then its initial stop, then the stop the source
 * reported for the first entry. A stop-based risk uses the average entry and the largest
 * position held, and needs the instrument's point value (futures); it is not available for
 * broker-priced (MT5) trades.
 */
export function tradeRisk(
  trade: Trade,
  annotation: RiskInputs | undefined,
  spec: InstrumentSpec | undefined,
): TradeRisk {
  const net = trade.netPnl;
  const withRisk = (risk: number | undefined, source: TradeRisk['source']): TradeRisk => {
    if (risk === undefined) return { source: 'none' };
    const r = net === null ? undefined : rMultiple(net, risk);
    return r === undefined ? { risk, source } : { risk, r, source };
  };

  if (annotation?.riskAmount !== undefined && annotation.riskAmount > 0) {
    return withRisk(annotation.riskAmount, 'amount');
  }
  const stop = annotation?.initialStop ?? trade.initialStop;
  if (stop === undefined || trade.brokerPnl || !spec) return { source: 'none' };
  return withRisk(
    riskFromStop(trade.direction, trade.avgEntry, stop, trade.maxPosition, spec.pointValue),
    'stop',
  );
}
