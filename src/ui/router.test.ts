import { describe, expect, it } from 'vitest';
import { href, parseHash } from './router';

describe('router', () => {
  it('parses routes and parameters', () => {
    const { route, params } = parseHash('#/trades?account=abc');
    expect(route).toBe('trades');
    expect(params.get('account')).toBe('abc');
  });
  it('parses the trade detail route, which is not in the navigation', () => {
    const { route, params } = parseHash('#/trade?id=acc%7Cmotivewave-csv%7C42');
    expect(route).toBe('trade');
    expect(params.get('id')).toBe('acc|motivewave-csv|42');
  });
  it('parses the add-trade route', () => {
    const { route, params } = parseHash('#/add-trade?date=2026-12-14');
    expect(route).toBe('add-trade');
    expect(params.get('date')).toBe('2026-12-14');
  });
  it('falls back to the dashboard', () => {
    expect(parseHash('').route).toBe('dashboard');
    expect(parseHash('#/nope').route).toBe('dashboard');
  });
  it('builds hrefs', () => {
    expect(href('accounts', { edit: 'x y' })).toBe('#/accounts?edit=x+y');
  });
});
