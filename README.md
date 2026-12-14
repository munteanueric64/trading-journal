# Trading Journal

A personal trading journal that runs entirely in the browser. It is a static web app
hosted on GitHub Pages; **all trade data stays in your browser (IndexedDB)** and is never
uploaded anywhere.

Built for futures order-flow trading (MotiveWave on Rithmic) and MT5 CFD/FX accounts.

> Status: early development (Phase 1 – MVP). See the [issues](../../issues) for progress.

## Features (planned, Phase 1)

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

## Local bridge (optional)

`/bridge` will contain Python scripts that export history from a locally running MT5
terminal into the journal's import format. Credentials are read only from environment
variables / a local `.env` file and are never committed.

## License

[MIT](LICENSE)
