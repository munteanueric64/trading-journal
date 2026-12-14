import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from './http';
import { Store } from './schema';

/**
 * Starts the journal on this computer: `node dist-server/main.js [--open]`.
 * Environment: TJ_DATA_DIR (default ~/Documents/TradingJournal), TJ_PORT (default 5174).
 */
const dataDir = resolve(process.env.TJ_DATA_DIR ?? join(homedir(), 'Documents', 'TradingJournal'));
const port = Number(process.env.TJ_PORT ?? 5174);
const here = dirname(fileURLToPath(import.meta.url));
const staticDir = resolve(here, '..', 'dist');
const KEEP_BACKUPS = 14;

/** Copies the database to backups/journal-YYYY-MM-DD.db once a day and keeps the last 14. */
function dailyBackup(store: Store): void {
  const dir = join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `journal-${new Date().toISOString().slice(0, 10)}.db`);
  if (!existsSync(file)) store.db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  const old = readdirSync(dir)
    .filter((f) => /^journal-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort()
    .slice(0, -KEEP_BACKUPS);
  for (const f of old) rmSync(join(dir, f));
}

function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

mkdirSync(dataDir, { recursive: true });
const dbPath = join(dataDir, 'journal.db');
const store = Store.open(dbPath);
dailyBackup(store);

const server = createServer(createHandler({ store, staticDir, port }));
server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(
      `Port ${port} is busy: the journal is probably already running at http://127.0.0.1:${port}/`,
    );
    // Started again from the launcher: show the running one.
    if (process.argv.includes('--open')) openBrowser(`http://127.0.0.1:${port}/`);
  } else {
    console.error(e);
  }
  process.exit(1);
});
// 127.0.0.1 only: the journal is not reachable from other computers.
server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Trading journal running at ${url}`);
  console.log(`Database: ${dbPath}`);
  console.log('Close this window (or press Ctrl+C) to stop it.');
  if (process.argv.includes('--open')) openBrowser(url);
});

const stop = () => {
  server.close();
  store.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
