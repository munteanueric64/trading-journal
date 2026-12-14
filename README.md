# Trading Journal

A personal trading journal that runs entirely in the browser. It is a static web app
hosted on GitHub Pages; **all trade data stays in your browser (IndexedDB)** and is never
uploaded anywhere.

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
- Light/dark theme, responsive layout, installable PWA (offline)

## Your data

- Data is stored in the browser's IndexedDB for the site you opened. Clearing site data
  deletes it — **export a backup regularly** (Settings → Backup).
- Never commit real broker exports to this repository. `/samples` contains only
  synthetic/anonymized files.

## Development

Requirements: Node.js 20+.

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (Vitest)
npm run typecheck  # TypeScript strict check
npm run build      # production build into dist/
npm run check      # typecheck + test + build
```

## Deployment

Every push to `main` is deployed to GitHub Pages by `.github/workflows/deploy.yml`.
One-time setup: repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.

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
