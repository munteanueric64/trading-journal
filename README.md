# Trading Journal

A personal trading journal that runs on your own computer: a small local server keeps
everything in one **SQLite database file** and you use the journal in your browser at
`http://127.0.0.1:5174`. Nothing is uploaded anywhere and the server only answers your own
computer.

Built for futures order-flow trading (MotiveWave on Rithmic) and MT5 CFD/FX accounts.

> Status: Phase 1 (MVP) done. See the [issues](../../issues) for what comes next.

## Features

- Import: MotiveWave executions CSV, MT5 history report (XLSX/HTML), generic CSV with column mapping
- Fill → trade reconstruction (FIFO, scale in/out, reversals; MT5 hedging by position)
- Trade log with filters (incl. not journaled / with screenshots), trade detail with notes,
  tags, setups, rating and screenshots
- Manual trade entry with the journal and screenshots in one form (edit/delete later)
- Dashboard: filters, $ / R switch, net P&L, trade and day win %, profit factor, avg win/loss,
  cumulative and daily P&L charts, recent trades, month calendar, account balances
- Daily P&L calendar and daily journal
- Full JSON backup/restore (including screenshots) with backup reminders
- Light/dark theme, responsive layout
- SQL views (`v_trades`, `v_days`) for your own analysis in any SQLite tool

## Install and start (Windows)

1. Install **Node.js LTS** (22.13 or newer) from [nodejs.org](https://nodejs.org).
2. Get this repository: `git clone https://github.com/munteanueric64/trading-journal.git`
   (or **Code → Download ZIP** and unzip it).
3. Double-click **`start-journal.bat`**. The first start installs the packages (a minute),
   then the journal opens in your browser. Keep the black window open while you use the
   journal; closing it stops the journal.

To update: `git pull` (or download the ZIP again) and start `start-journal.bat`; it rebuilds
the app. Your data is not in the program folder, so updates never touch it.

On macOS/Linux: `npm ci && npm run build && npm start -- --open`.

## Your data

- Everything is in **`Documents\TradingJournal\journal.db`** (set the `TJ_DATA_DIR`
  environment variable to use another folder; `TJ_PORT` changes the port, default 5174).
  Screenshots are stored inside the database.
- Every start copies the database to `TradingJournal\backups\journal-YYYY-MM-DD.db` (once
  a day, the last 14 are kept). **Settings → Backup** downloads everything as one JSON file;
  keep one somewhere else too (another disk or cloud folder).
- **Moving from the browser version** (the old GitHub Pages site): there, Settings →
  Download backup; here, Settings → Restore from file. The format is the same.
- Analysis: open `journal.db` in any SQLite tool (e.g. DB Browser for SQLite) and query the
  views `v_trades` (one row per trade with its journal fields) and `v_days` (per account and
  trading day). Example:

  ```sql
  SELECT setup, COUNT(*) AS trades, ROUND(SUM(net_pnl), 2) AS net
  FROM v_trades GROUP BY setup ORDER BY net DESC;
  ```

- Never commit real broker exports or a `journal.db` to this repository. `/samples` contains
  only synthetic/anonymized files.

## Development

Requirements: Node.js 22.13+ (the server uses the built-in `node:sqlite`).

```bash
npm install
npm run build && npm start   # build the app and the server, start it on 127.0.0.1:5174
npm run dev                  # UI with hot reload; /api goes to the running server
npm test                     # unit tests (Vitest)
npm run typecheck            # TypeScript strict check
npm run check                # typecheck + test + build
```

## Demo

The GitHub Pages site is the last browser-only version (data in the browser's IndexedDB).
It stays online as a demo and is no longer updated.

## Getting data in

There is no broker connection or local script: export the history from your platform and
drop the file on the **Import** page.

- **MotiveWave:** export the executions list as CSV (`Executions_*.csv`).
- **MT5:** History tab → right click → Report → Excel (`.xlsx`) or HTML.
- **Anything else:** a CSV of executions; map its columns once and save the mapping as a
  preset.

Re-importing a file (or an overlapping one) only adds new executions.

- **By hand:** Trades → **+ Add trade** (or a day in the Calendar → **+ Add trade on this
  day**). Enter entry/exit time and price; for CFD/FX also the profit shown by the platform.
  The account, symbol and quantity are remembered for the next one. Manual trades are
  merged with imported executions of the same symbol when they overlap in time, so do not
  enter a trade by hand that you will also import.

## License

[MIT](LICENSE)
