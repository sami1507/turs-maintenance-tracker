# Notes and known limits

Turs is a portfolio project. It demonstrates a complete, tested slice of a maintenance tool; it is not a product and has not been run in a plant.

## Not production-ready

- **No deployment and no HTTPS setup.** The repository holds source only. With `NODE_ENV=production` the session cookie is `Secure` and HSTS is sent, so it must sit behind HTTPS.
- **No user management.** People exist only through the seed (or SQL). There is no sign-up, password change or reset.
- **Demo mode is a convenience, not a feature.** `DEMO_MODE=true` exposes a passwordless sign-in for the seeded accounts. It is off unless explicitly enabled and must never be used with real data.
- **CSRF protection is `SameSite=Lax` plus a required custom header**, not a per-session token.
- **Rate limiting covers sign-in only** and is kept in process memory, so it does not span multiple instances.
- **Sessions last a fixed 12 hours** (configurable) with no sliding renewal.
- **No audit trail beyond the work-order timeline and the stock ledger.**

## Functional limits

- One plant, one time zone. Shift times (06:00 / 14:00 / 22:00) are fixed in the `shift_window` SQL function.
- Whether a fault stops the machine is decided when it is reported and cannot be changed later. Closed orders cannot be reopened — report a new fault instead.
- Downtime is measured from report to close-out. There is no planned-production calendar, so no availability or OEE figures.
- Lists are capped (200 work orders, 50 ledger rows per part) and not paginated.
- No push updates: the floor and fault list poll every 30 seconds, the current handover every 60.
- Text typed by people (fault titles, notes, causes) is shown as written and is not translated. The rare validation message that only the server can produce is in English.
- Charts keep a left-to-right axis in Arabic as well.

## What was and was not verified

- Built and tested with Node.js 22.23.5 and PostgreSQL 16.15 on Linux. Other versions are expected to work but were not tried.
- Browser checks ran in headless Google Chrome only. Firefox, Safari and real phones were **not** tested. The CSS relies on `light-dark()`, `:has()` and `color-mix()`, so browsers older than early 2024 will not render it correctly.
- Accessibility was checked with axe-core and by keyboard in the automated journey. No screen-reader testing was done.
- `docker-compose.yml` is provided for convenience but could **not** be run in the environment this was built in (no Docker daemon). The manual `psql` setup in the README is the path that was actually exercised.
- The browser script (`scripts/e2e.mjs`) is run locally and is not part of CI.
- No load or performance testing beyond the concurrent-stock test.
