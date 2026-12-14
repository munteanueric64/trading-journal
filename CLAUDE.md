# CLAUDE.md — project conventions

Personal trading journal that runs on the user's computer (Windows): a local Node server
(`server/`, built-in `node:sqlite`) keeps the data in one SQLite file and serves the
Preact SPA (Vite + TypeScript strict). Data comes in only as files the user imports
(no broker APIs). The GitHub Pages site is the frozen browser-only demo (no deploy workflow).

## Commands

| Task                             | Command                                                                     |
| -------------------------------- | --------------------------------------------------------------------------- |
| Build app + server, start        | `npm run build && npm start` (127.0.0.1:5174; Windows: `start-journal.bat`) |
| Dev server (UI hot reload)       | `npm run dev` (proxies `/api` to the running server)                        |
| Unit tests                       | `npm test` (watch: `npm run test:watch`)                                    |
| Type check                       | `npm run typecheck`                                                         |
| Build                            | `npm run build` (app → `dist/`, server → `dist-server/main.js`)             |
| Format                           | `npm run format` / `npm run format:check`                                   |
| All checks (run before every PR) | `npm run check && npm run format:check`                                     |

## Workflow rules

- Never push to `main`. One `feat/...` (or `fix/`, `chore/`, `ci/`) branch and one PR per issue.
- Conventional Commits (`feat(import): ...`, `fix(domain): ...`, `test: ...`, `docs: ...`).
- PR description: what/why, linked issue (`Closes #n`), testing steps.
- Keep this file up to date when conventions or architecture change.

## Hard rules

- **Clean-room:** do not copy code from other trading journals (e.g. d-rozier.github.io has
  no license). Use them only as feature/UX reference.
- **No real data in the repo:** no account numbers, names, credentials, real exports.
  `/samples` holds only synthetic or anonymized files (fake account, renumbered IDs,
  shifted prices).
- **Secrets:** no credentials, API keys or tokens anywhere in the repo or the frontend.
- Parsers and P&L/statistics code must have unit tests.

## Architecture

```
src/
  domain/     pure logic: types, instruments, P&L, pairing (fills → trades), stats. No DOM, no DB.
  importers/  one module per source; each returns normalized fills (or closed positions).
  app/        app-level logic without UI, shared by server and UI: stored record types
              (records.ts), ids, annotation cleaning, backup format/parse, import planning.
  ui/         Preact UI: api.ts (fetch client, dataVersion), db.ts (useLiveQuery hook),
              router.ts (hash routes), theme.ts, format.ts, icons.tsx, charts/, components/,
              pages/ (Dashboard, Trades, TradeDetail, Calendar, Import, AddTrade, Accounts,
              Settings).
  styles/     CSS variables (light/dark tokens).
server/
  sqlite.ts   generic Table<T> over node:sqlite (camelCase fields ↔ snake_case columns).
  schema.ts   table specs, SQL views, migrations (PRAGMA user_version), Store.
  store/      repositories (import, rebuild, annotations, journal, settings, manual, backup).
  api.ts      readable tables + the command list (RPC). http.ts: request handling. main.ts: start.
start-journal.bat  Windows launcher (checks Node, installs, builds, starts, opens browser).
public/       manifest.webmanifest, icons (drawn by scripts/make_icons.py).
samples/      anonymized example exports used by tests.
```

### Decisions

- **UI language:** English. Docs: English.
- **Framework:** Preact + @preact/signals (small, component model for tables/forms).
- **Routing:** hash router (kept from the Pages version; the server also falls back to index.html).
- **Time:** store all timestamps as UTC epoch ms. Futures trading day starts 17:00
  America/Chicago. Display in the user's timezone (default Europe/Bucharest).
  MT5 reports have no timezone → server timezone configured per account.
- **Money:** JS numbers, round to cents with `domain/money.ts` when aggregating/displaying.
- **Trades are derived** from fills and can be rebuilt at any time. User data (notes, tags,
  setup, rating, rules followed, initial stop, screenshots) lives in a separate
  `TradeAnnotation` keyed by a stable trade id (hash of the first fill), so rebuilds and
  re-imports never lose it.
- **Annotations:** autosaved from the trade page (`#/trade?id=`). Tag and setup names are stored
  on the annotation; the `tags`/`setups` tables only feed suggestions. Screenshots are Blobs
  in the database (paste, drop or file picker; uploaded after a manual trade is saved). R-multiple: annotation risk amount, else initial
  stop × largest position × point value (`domain/risk.ts`); MT5 trades need the risk amount.
- **Local server:** listens on 127.0.0.1 only; checks the Host header (DNS rebinding) and
  requires a same-origin `Origin` on every non-GET request (CSRF). Reads:
  `GET /api/tables/:name[?field=value]`, `/api/tables/:name/:key` (fills are not exposed).
  Writes: `POST /api/rpc/:command {args}` (commands in `server/api.ts`, all synchronous in one
  transaction where needed). Screenshots: `POST /api/screenshots?tradeId=|day=` (raw image
  body), `GET /api/screenshots/:id/image`. `GET /api/backup` returns the backup JSON.
  Data dir `~/Documents/TradingJournal` (`TJ_DATA_DIR`), port 5174 (`TJ_PORT`); a daily
  `VACUUM INTO` copy goes to `backups/` (last 14 kept).
- **Database:** add a migration step in `Store.migrate` and bump `SCHEMA_VERSION` when tables
  change; a newer database is refused. Views `v_trades` and `v_days` are for the user's own
  SQL analysis: keep their columns stable.
- **UI data access:** only through `ui/api.ts` (`list`, `get`, `call`, `uploadScreenshot`).
  Every command bumps `dataVersion`, which re-runs all `useLiveQuery` hooks; reads are cached
  per URL until then. Reads inside `useLiveQuery` must never call a command (it would loop).
- **Backup:** versioned JSON (`app/backupFormat.ts`, `server/store/backup.ts`,
  `format: trading-journal-backup`, `version`). Same format as the browser version.
  Trades are not exported (rebuilt after restore); screenshots are base64. Restore validates
  first, then replaces everything in one transaction. Bump `BACKUP_VERSION` and add a
  migration in `parseBackup` when the stored shape changes; never drop old versions.
- **Look:** fixed dark sidebar (drawer under 900px) with "Add trade", light content area with
  rounded white cards; purple accent; tokens in `styles/base.css` (light and dark). Inter is
  bundled from `@fontsource-variable/inter` (latin subsets, `styles/fonts.css`): no font CDN.
  Icons are inline SVG paths in `ui/icons.tsx`, drawn for this app. The layout was modelled on
  screenshots of another journal; nothing was copied from it (see Clean-room).
- **Dashboard (`ui/components/Overview.tsx`):** filters (range, account, symbol, setup) and a
  `$ / R` switch (stored in localStorage), five KPI cards with small SVG figures
  (`Gauges.tsx`, counts always printed), cumulative and daily charts, recent trades and a
  month calendar (`MiniCalendar.tsx`); account cards with fees/payouts/ledger below. Pure
  helpers in `app/dashboard.ts`. In R, only trades with a known risk count.
- **Charts:** Chart.js, registered in `ui/charts/chartjs.ts` and loaded only via dynamic
  import (`ChartCanvas`), so it stays out of the main bundle. Colors come from the CSS
  tokens and rebuild on theme change. One y-axis per chart; profit/loss also shown by sign
  and position, never by color alone. Daily figures group trades by the trading day of
  their open time (`domain/daily.ts`), the same day the Trades filter and calendar use.
- **Manual trades:** `#/add-trade` (edit: `?edit=<tradeId>`, prefill: `?date=`, `?account=`).
  A manual trade is one entry + optional exit fill with source `manual`, external ids
  `manual:<key>:open|close` (`domain/manualTrade.ts`), saved as its own import batch
  (`server/store/manualTrades.ts`), so it shows in the import history. Editing undoes that batch and re-imports
  with the same key: the trade id and its journal stay. Without an instrument spec (CFD/FX) the
  platform profit is required and stored as `brokerProfit`. The journal fields are one shared
  component (`ui/components/JournalFields.tsx`) for the trade page and the add form.
  "Journaled" = setup, notes, tags, rating or rules answer (`domain/journaled.ts`).
- **Calendar:** month grid Monday-first with a week total column; a day groups trades by
  trading day (as everywhere). The daily journal (pre/post session) is per day, not per
  account, and is removed when emptied; day screenshots use `Screenshot.day`.
- **Live queries:** `useLiveQuery` returns `undefined` until the result for the _current_ deps
  arrives. Forms that initialise from a query must wait for it (and be keyed by the record id).
- **Pairing:** one central engine. Strategy `fifo-flat` (futures, MT5 netting: a trade
  runs from flat to flat; reversal fills are split) and `position-id` (MT5 hedging).
- **Dedup:** fill id = hash(account, source, external id); fallback hash of fields +
  occurrence index when the source has no id.
- **MT5:** use the broker's profit/commission/swap from the report (CFD contract sizes
  are not in the report). R-multiple needs the _initial_ stop: the report's S/L is the
  last one (may have been moved to break-even).
- **No broker APIs (user decision):** Rithmic R|Protocol would need conformance approval
  and the user prefers uploading files; futures data comes from MotiveWave CSV exports, MT5
  from its reports.

### Known source formats

- **MotiveWave `Executions_*.csv`:** `Account,Ticket,Order ID,Underlying,Symbol,Exchange,
Time,Action,Quantity,Price,Commission,Fill Id`. Time like `09/15/2026 18:39:18.876+0300`
  (has UTC offset). Action `BOT`/`SLD`. One row per order (avg price, may not be on tick,
  rounded to 2 decimals). Commission and Fill Id empty → commissions from settings,
  dedup on Order ID.
- **MT5 Trade History Report (XLSX/HTML):** single sheet with sections `Positions`,
  `Orders`, `Deals`, `Results` stacked vertically; header rows repeat column names
  (`Time`, `Price` twice in Positions). Parse by column index, not by filtered values.
  XML parts inside the XLSX are **UTF-16 LE** (BOM `FF FE`). Times have no offset → the
  account's server timezone is required. Trades come from `Positions` (open + close fill per
  position, broker profit/commission/swap used as-is); `Deals` balance rows → first deposit is
  the starting balance, later ones become ledger entries. `Results` figures are kept as
  `reported` and the importer warns if positions don't add up. The `Name:` row (account
  holder) is never read. `S / L` is the _last_ stop, so it is not used as the initial stop.
- **MT5 HTML report:** same layout as the XLSX, written as UTF-16 LE; data rows contain
  hidden filler cells (`class="hidden"`, Positions `colspan="8"`, Deals one cell) that must
  be skipped; numbers use a space as thousands separator (`5 182.69`); all cells are text.
  `readHtmlTableGrid` turns it into the same grid as the XLSX, so one parser serves both.
- **Generic CSV (`importers/genericCsv.ts`):** any execution CSV the detector does not know
  opens the column mapper. The `CsvMapping` names columns by header, plus delimiter, lines to
  skip, date order (`ymd`/`mdy`/`dmy`/epoch), timezone for times without an offset, decimal
  separator and buy/sell values (or the quantity sign). Mappings are saved as presets in
  `settings.csvPresets` (so they are in backups) and re-applied when a file has all their
  columns. Dedup uses the execution id column, else a hash of the row fields.
- **FivePercent (The5ers) MT5 server time:** observed UTC+2 in December 2026. Whether the
  summer offset follows EU or US DST is not verified yet.
- **UI checks:** besides unit tests, drive the built app with Playwright (`npm run build`,
  `TJ_DATA_DIR=<temp dir> npm start`, import the files in `/samples` through the UI) before
  opening a UI PR.
- **Verification habit:** every importer has an end-to-end test (sample → DB → trades →
  balance) whose expected values are computed independently from the sample.
