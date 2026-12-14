# CLAUDE.md — project conventions

Personal trading journal: static SPA (Vite + TypeScript strict + Preact), data in IndexedDB
(Dexie), deployed to GitHub Pages. Optional Python bridge in `/bridge`.

## Commands

| Task                             | Command                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| Dev server                       | `npm run dev`                                                                         |
| Unit tests                       | `npm test` (watch: `npm run test:watch`)                                              |
| Type check                       | `npm run typecheck`                                                                   |
| Build                            | `npm run build` (output `dist/`, base `/trading-journal/`, override with `BASE_PATH`) |
| Format                           | `npm run format` / `npm run format:check`                                             |
| All checks (run before every PR) | `npm run check && npm run format:check`                                               |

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
- **Secrets:** bridge credentials only via environment variables / `.env` (gitignored).
  Never in frontend code.
- Parsers and P&L/statistics code must have unit tests.

## Architecture

```
src/
  domain/     pure logic: types, instruments, P&L, pairing (fills → trades), stats. No DOM, no DB.
  importers/  one module per source; each returns normalized fills (or closed positions).
  db/         Dexie schema + repositories.
  app/        app-level logic without UI (import planning: account matching, reconciliation).
  ui/         Preact UI: db.ts (single Dexie instance + useLiveQuery hook), router.ts (hash
              routes), theme.ts, format.ts, components/, pages/ (Dashboard, Trades, TradeDetail, Calendar, Import,
              Accounts, Settings).
  pwa/        service worker generator (used by vite.config.ts at build) + registration/update.
  styles/     CSS variables (light/dark tokens).
public/       manifest.webmanifest, icons (drawn by scripts/make_icons.py).
bridge/       Python scripts run locally on Windows (MT5 export, Rithmic skeleton).
samples/      anonymized example exports used by tests.
```

### Decisions

- **UI language:** English. Docs: English.
- **Framework:** Preact + @preact/signals (small, component model for tables/forms).
- **Routing:** hash router (GitHub Pages has no SPA rewrites).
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
  in IndexedDB (paste, drop or file picker). R-multiple: annotation risk amount, else initial
  stop × largest position × point value (`domain/risk.ts`); MT5 trades need the risk amount.
- **Backup:** versioned JSON (`db/backup.ts`, `format: trading-journal-backup`, `version`).
  Trades are not exported (rebuilt after restore); screenshots are base64. Restore validates
  first, then replaces everything in one transaction. Bump `BACKUP_VERSION` and add a
  migration in `parseBackup` when the stored shape changes; never drop old versions.
- **Charts:** Chart.js, registered in `ui/charts/chartjs.ts` and loaded only via dynamic
  import (`ChartCanvas`), so it stays out of the main bundle. Colors come from the CSS
  tokens and rebuild on theme change. One y-axis per chart; profit/loss also shown by sign
  and position, never by color alone. Daily figures group trades by the trading day of
  their open time (`domain/daily.ts`), the same day the Trades filter and calendar use.
- **Calendar:** month grid Monday-first with a week total column; a day groups trades by
  trading day (as everywhere). The daily journal (pre/post session) is per day, not per
  account, and is removed when emptied; day screenshots use `Screenshot.day`.
- **Live queries:** `useLiveQuery` returns `undefined` until the result for the _current_ deps
  arrives. Forms that initialise from a query must wait for it (and be keyed by the record id).
- **PWA / offline:** no Workbox. At build, a small plugin in `vite.config.ts` writes
  `dist/sw.js` with every built file (maps excluded) and a content hash as cache version.
  The worker precaches everything, answers navigations with the cached `index.html` and
  assets from cache (`ignoreVary`: module scripts carry an Origin header). A new build waits
  until the user clicks "Reload" in the update bar. Only active in production builds.
- **Pairing:** one central engine. Strategy `fifo-flat` (futures, MT5 netting: a trade
  runs from flat to flat; reversal fills are split) and `position-id` (MT5 hedging).
- **Dedup:** fill id = hash(account, source, external id); fallback hash of fields +
  occurrence index when the source has no id.
- **MT5:** use the broker's profit/commission/swap from the report (CFD contract sizes
  are not in the report). R-multiple needs the _initial_ stop: the report's S/L is the
  last one (may have been moved to break-even).
- **Rithmic API:** R|Protocol requires Rithmic conformance approval before production
  access; until then futures data comes from MotiveWave / R|Trader Pro CSV exports.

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
  `npx vite preview`, import the files in `/samples` through the UI) before opening a UI PR.
- **Verification habit:** every importer has an end-to-end test (sample → DB → trades →
  balance) whose expected values are computed independently from the sample.
