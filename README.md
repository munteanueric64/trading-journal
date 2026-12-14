# Trading Journal

A personal trading journal that runs entirely in the browser. It is a static web app
hosted on GitHub Pages; **all trade data stays in your browser (IndexedDB)** and is never
uploaded anywhere.

Built for futures order-flow trading (MotiveWave on Rithmic) and MT5 CFD/FX accounts.

> Status: Phase 1 (MVP) done. See the [issues](../../issues) for what comes next.

## Features

- Import: MotiveWave executions CSV, MT5 history report (XLSX/HTML), generic CSV with column mapping
- Fill → trade reconstruction (FIFO, scale in/out, reversals; MT5 hedging by position)
- Trade log with filters, trade detail with notes, tags, setups, rating and screenshots
- Dashboard: net P&L, win rate, profit factor, expectancy, avg win/loss, max drawdown, equity curve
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

## License

[MIT](LICENSE)
