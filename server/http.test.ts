import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHandler, isAllowed } from './http';
import { Store } from './schema';

let store: Store;
let server: Server;
let base: string;
let dir: string;
let origin: string;

beforeEach(async () => {
  store = Store.open(':memory:');
  dir = mkdtempSync(join(tmpdir(), 'tj-static-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>app</title>');
  let handler: ReturnType<typeof createHandler> | undefined;
  server = createServer((req, res) => void handler!(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  handler = createHandler({ store, staticDir: dir, port });
  base = `http://127.0.0.1:${port}`;
  origin = base;
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const rpc = (name: string, ...args: unknown[]) =>
  fetch(`${base}/api/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ args }),
  });

const account = {
  name: 'Eval',
  platform: 'motivewave',
  kind: 'prop-evaluation',
  status: 'active',
  currency: 'USD',
  startingBalance: 25000,
  pairing: 'fifo-flat',
  externalIds: [],
  commissions: { MES: 0.5 },
  tradingDay: 'cme',
};

describe('isAllowed', () => {
  const ok = (headers: Record<string, string>, method = 'POST') =>
    isAllowed({ headers, method } as never, 5174);
  it('accepts only local hosts and the app origin for changes', () => {
    expect(ok({ host: '127.0.0.1:5174' }, 'GET')).toBe(true);
    expect(ok({ host: 'localhost:5174' }, 'GET')).toBe(true);
    expect(ok({ host: 'evil.example:5174' }, 'GET')).toBe(false);
    expect(ok({ host: '127.0.0.1:5174', origin: 'http://127.0.0.1:5174' })).toBe(true);
    expect(ok({ host: '127.0.0.1:5174', origin: 'https://evil.example' })).toBe(false);
    expect(ok({ host: '127.0.0.1:5174' })).toBe(false);
  });
});

describe('HTTP API', () => {
  it('runs commands and reads tables', async () => {
    const created = await (await rpc('createAccount', account)).json();
    expect(created).toMatchObject({ name: 'Eval' });
    const res = await rpc('importFills', {
      accountId: created.id,
      source: 'motivewave-csv',
      fileName: 'a.csv',
      fills: [
        ['buy', 6000, 0],
        ['sell', 6004, 1],
      ].map(([side, price, seq]) => ({
        source: 'motivewave-csv',
        externalId: `o${seq}`,
        symbol: 'MESZ6',
        root: 'MES',
        side,
        qty: 1,
        price,
        time: Date.parse('2026-12-09T15:00:00Z') + Number(seq) * 60_000,
        commission: 0,
        commissionReported: false,
        fees: 0,
        seq,
      })),
    });
    expect((await res.json()).batch.addedFills).toBe(2);
    const trades = await (await fetch(`${base}/api/tables/trades?accountId=${created.id}`)).json();
    expect(trades).toHaveLength(1);
    expect(trades[0].netPnl).toBe(19);
    expect(
      await (await fetch(`${base}/api/tables/trades/${encodeURIComponent(trades[0].id)}`)).json(),
    ).toMatchObject({ netPnl: 19 });
    expect(await (await fetch(`${base}/api/tables/trades/nope`)).json()).toBeNull();
  });

  it('stores screenshots and serves the image', async () => {
    const up = await fetch(`${base}/api/screenshots?tradeId=t1`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', Origin: origin },
      body: new Uint8Array([137, 80, 78, 71]),
    });
    const meta = await up.json();
    expect(meta).toMatchObject({ tradeId: 't1', mime: 'image/png' });
    const list = await (await fetch(`${base}/api/tables/screenshots?tradeId=t1`)).json();
    expect(list).toEqual([meta]);
    const img = await fetch(`${base}/api/screenshots/${meta.id}/image`);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect([...new Uint8Array(await img.arrayBuffer())]).toEqual([137, 80, 78, 71]);
    const bad = await fetch(`${base}/api/screenshots?tradeId=t1`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: origin },
      body: 'x',
    });
    expect(bad.status).toBe(415);
    const svg = await fetch(`${base}/api/screenshots?tradeId=t1`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/svg+xml', Origin: origin },
      body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    });
    expect(svg.status).toBe(415);
  });

  it('downloads a backup and restores it, rejecting invalid files', async () => {
    await rpc('createAccount', account);
    const backup = await (await fetch(`${base}/api/backup`)).text();
    await rpc('deleteAllData');
    expect(await (await fetch(`${base}/api/tables/accounts`)).json()).toEqual([]);
    expect((await rpc('restoreBackup', backup)).status).toBe(200);
    expect(await (await fetch(`${base}/api/tables/accounts`)).json()).toHaveLength(1);
    const bad = await rpc('restoreBackup', '{"format":"x"}');
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/not a trading journal backup/);
  });

  it('refuses foreign origins, unknown routes and paths outside the app', async () => {
    const foreign = await fetch(`${base}/api/rpc/deleteAllData`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: '{}',
    });
    expect(foreign.status).toBe(403);
    expect((await rpc('noSuchCommand')).status).toBe(404);
    expect((await fetch(`${base}/api/tables/fills`)).status).toBe(404);
    const outside = await fetch(`${base}/..%2f..%2fetc/passwd`);
    expect(outside.status).toBe(404);
    expect(await (await fetch(`${base}/missing/page`)).text()).toContain('<title>app</title>');
  });
});
