import { describe, expect, it } from 'vitest';
import { href, parseHash } from './router';

describe('router', () => {
  it('parses routes and parameters', () => {
    const { route, params } = parseHash('#/trades?account=abc');
    expect(route).toBe('trades');
    expect(params.get('account')).toBe('abc');
  });
  it('falls back to the dashboard', () => {
    expect(parseHash('').route).toBe('dashboard');
    expect(parseHash('#/nope').route).toBe('dashboard');
  });
  it('builds hrefs', () => {
    expect(href('accounts', { edit: 'x y' })).toBe('#/accounts?edit=x+y');
  });
});
