# Progress — Turs (تُرس)

Last updated: 3 December 2026 (uploaded; CI verified). Built 30 November 2026.

## Done

Everything in the scope of [PLAN.md](PLAN.md):

- PostgreSQL schema in two migrations, a migration runner, a deterministic demo seed, `db:migrate` / `db:seed` / `db:reset`.
- API: sign-in and sessions, two roles, floor, work orders (report, claim, assign, notes, parts, close), spare parts with a ledger, downtime insights, shift handover.
- Web app: sign-in, floor board, fault list, work-order page, parts, insights (Pareto), handover (printable); Arabic and English, RTL and LTR, light and dark, phone to desktop.
- Tests, lint, formatting, type checks, production build, CI workflow, documentation, real screenshots.

## Acceptance criteria

| # | Criterion (short) | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Clean clone + README → running app | ✅ | fresh `git clone`, `npm ci`, `.env` from the example, migrate, seed, `npm start`, smoke requests and the browser journey all passed |
| 2 | Schema only from migrations; reset; consistent seed | ✅ | `seed.test.ts`; second `db:migrate` applies nothing; second `db:seed` refuses politely |
| 3 | Core journey in a browser; data survives restarts | ✅ | `scripts/e2e.mjs` (21 checks); restart check below |
| 4 | One open stoppage per machine, enforced by the database | ✅ | API test + direct `INSERT` rejected with `23505` |
| 5 | Stock never negative, also under concurrency; ledger complete | ✅ | 9 simultaneous requests for 5 parts → exactly 5 succeed, stock 0, ledger sums to −5 |
| 6 | Role and assignee permissions on the server | ✅ | `workOrders.test.ts`, `parts.test.ts` |
| 7 | Handover clamps downtime to the shift; DST-safe windows | ✅ | `insights-handover.test.ts` (21:30–23:00 stop → 30 min + 60 min; 9-hour night on 24 Oct 2026) |
| 8 | Arabic + English everywhere; RTL/LTR; choices persist | ✅ | dictionary parity test; browser journey switches language and reloads |
| 9 | Loading, empty, error, success states; translated validation | ✅ | implemented on every screen; validation and error mapping covered by tests |
| 10 | Phone/tablet/desktop; light/dark; no axe violations | ✅ (automated) | axe-core: 16 screen scans (English/light, Arabic/dark), 0 violations; screenshots at 1440 px and 390 px |
| 11 | All checks pass locally; CI workflow without secrets | ✅ locally and on GitHub Actions | `npm run check`; CI run 47036232276 |
| 12 | No secrets in the repository | ✅ | `.env` is git-ignored and absent from `git ls-files`; CI uses throwaway container credentials |

## Checks that were actually run

Environment: Linux, Node.js 22.23.5, npm 10.9.9, PostgreSQL 16.15, Google Chrome for Testing 153 (headless).

| Command | Result |
| --- | --- |
| `npm ci` (clean clone) | installed; `npm audit`: 0 vulnerabilities |
| `npm run format:check` | all files formatted |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run typecheck` | server and web clean |
| `npm run test -w server` | 5 files, **41 / 41** passed (real PostgreSQL, database `turs_test`) |
| `npm run test -w web` | 5 files, **28 / 28** passed |
| `npm run build` | server compiled; web bundle 396.6 kB JS (121.0 kB gzip), 40.4 kB CSS (8.2 kB gzip) |
| `npm run db:migrate` on an empty database | applied `0001_core_schema.sql`, `0002_shift_handover.sql`; a second run applied nothing |
| `npm run db:seed` | 4 users, 11 machines, 14 parts, 51 work orders; a second run refused ("already has data") |
| Smoke requests against `npm start` | health 200 · demo sign-in 200 · password sign-in 200 · `/api/parts` without a session 401 · SPA fallback serves `index.html` |
| `node scripts/e2e.mjs` | **21 / 21** checks passed, no browser console errors (run against the dev database and against the clean clone) |
| `node scripts/e2e.mjs --a11y` | 16 scans, 0 axe violations (also run against the Vite dev server) |
| `npm run dev` | API reachable through the Vite proxy; pages load |

**Persistence after restart** (database and app both stopped and started again):

```
before restart   work orders 52 | heater stock 8 | ledger rows 43 | E2E order: done
after restart    work orders 52 | heater stock 8 | ledger rows 43 | E2E order: done
through the API  HTR-CRT-500 stock 8 · E2E order status "done", category "electrical"
```

### Defects found by these checks, and fixed

1. **Daily downtime was inflated on quiet days.** A `LEFT JOIN` produced a NULL row for days without stoppages and `greatest()`/`least()` silently ignored the NULLs, adding up to 24 h per empty day. Caught by the insights test (expected 120 min, got 7066); fixed with an aggregate `FILTER`.
2. **Dates rendered as "3019:35 · 11/" in Arabic.** `Intl`'s Arabic patterns embed bidi marks that scramble inside left-to-right runs. Found in the first screenshots; dates are now composed from numeric parts. A unit test guards it.
3. **Durations and quantities read backwards in Arabic** where a left-to-right style had been applied to mixed text. Found in screenshots; fixed by isolating only the digits.
4. **Dark-mode contrast of 1.67 : 1** on the headline KPI (amber on a light plate). Found by axe; the plate is now dark in both schemes.
5. **Sign-in poster outside any landmark.** Found by axe; it is now the page `<header>`.
6. **"Too short" validation never fired for programmatic values** and ignored padding spaces. Found by the form test; length is now checked on the trimmed value, like the server does.

## Not verified

- `docker compose up -d db` — no Docker daemon was available. The manual `psql` setup is the tested path.
- Firefox, Safari, and physical phones or tablets. Only headless Chrome at desktop and phone viewport sizes.
- Screen readers. Accessibility evidence is axe-core plus keyboard-driven automation only.
- `NODE_ENV=production` behind real HTTPS (secure cookie, HSTS). Local runs used development mode serving the built app.
- Performance or load beyond the concurrent-stock test.

## Remaining / ideas for a next iteration

- User management (invite, deactivate, password change) so the app does not depend on the seed.
- Preventive-maintenance schedule that opens work orders by itself.
- Planned production time per line, to report availability instead of raw downtime.
- Pagination and server-sent updates for large plants.
- Run the browser journey in CI with a pinned Chromium.

## Upload status

**On GitHub since 3 December 2026:** https://github.com/sami1507/turs-maintenance-tracker (public; the repository and its MIT licence were created by the account owner, and the project history was added on top of that initial commit).

- Pushed `main`; the remote head was read back and matched the local commit.
- **GitHub Actions: first run passed** (run 47036232276, 3 Dec 2026) — formatting, lint, type check, 41 API tests against the PostgreSQL 16 service + 28 web tests, build, migrate + seed on an empty database, and the smoke test of the built app all succeeded.
- Not deployed anywhere: the repository holds source only, there is no live demo link.

## 8 December 2026 — review pass

Branch `fix/insights-labels-and-targets`, opened as a pull request; not merged, not deployed.

- The Pareto chart's hover text was English on the Arabic screen (`FW-01: 847 min, 13 stops, 48.7%`, with "1 stops" in English). It now comes from the dictionary in both languages.
- The by-cause bars animated from their centre: `transform-origin: inline-start` is not a valid value, so it was ignored. They now grow from the side each language starts on.
- The "open jobs" link on each machine card and the "All faults" link above a work order were 20px tall. Both are now at least 24px (WCAG 2.2, 2.5.8).
- `scripts/e2e.mjs` counted the stock ledger's rows before they had loaded, so "ledger shows the consumption and the receipt" failed on every run here. It now waits for the first row.
- `insights-handover.test.ts` failed in the first 45 minutes after the plant's midnight: "last 1 day" starts at midnight, so part of a 45-minute stoppage fell outside it. The test now asks for two days.

Checks: `npm run check` (format, lint, typecheck, 41 server + 28 web tests, build) and `node scripts/e2e.mjs` (21 checks) pass. axe (WCAG 2.0–2.2 A/AA) on all six screens at 1440 and 390px in Arabic and English: no violations, no sideways scrolling.

