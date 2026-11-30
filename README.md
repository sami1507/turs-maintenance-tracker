# Turs · تُرس

**Fault, downtime and spare-parts tracking for small production lines — in Arabic and English.**

Turs ("cog" in Arabic) is a small maintenance desk for a plant that has outgrown the paper logbook and the WhatsApp group but does not need a full CMMS. Anyone on the floor reports a fault in ten seconds; a technician picks it up, logs what they found, takes spare parts off the shelf *inside the work order*, and closes it with a root cause. The supervisor sees which machines actually cost the plant its time, and every shift ends with a handover sheet written from the data instead of from memory.

> Status: a working portfolio project with demo data. It runs locally end to end and its checks pass (see [PROGRESS.md](PROGRESS.md)), but it is **not** production-hardened — read [NOTES.md](NOTES.md) before using it for anything real. [ملخص بالعربية ↓](#ملخص-بالعربية)

| Floor (English, light) | Floor on a phone (Arabic, dark) |
| --- | --- |
| ![Floor view with one machine down](docs/screenshots/floor-en.png) | <img src="docs/screenshots/floor-ar-mobile-dark.png" alt="Arabic floor view on a phone in dark mode" width="260"> |

| Work order with a live downtime clock | Downtime Pareto |
| --- | --- |
| ![Work order detail](docs/screenshots/order-en.png) | ![Insights with Pareto chart](docs/screenshots/insights-en.png) |

| Shift handover | Arabic (RTL): floor and fault report |
| --- | --- |
| ![Shift handover sheet](docs/screenshots/handover-en.png) | ![Arabic floor view](docs/screenshots/floor-ar.png) ![Arabic report dialog](docs/screenshots/report-ar.png) |

All screenshots were captured from the running app on the seeded demo data with `node scripts/e2e.mjs --shots=ar|en`. None of them are mock-ups. More in [docs/screenshots](docs/screenshots).

## Who it is for

- **Technicians** on shift: see what is down, claim a job, log notes and parts, close it out.
- **Shift supervisors** in a plant with a handful of lines: assign work, keep the spare-parts shelf honest, and see where the downtime really comes from.

## What it does

1. **Live floor board** — every machine on every line as a nameplate with an indicator lamp. A stopped machine shows a hazard band and a downtime clock that ticks every second.
2. **Fault reports and work orders** — report → pick up (or be assigned) → notes → parts → close out with a cause category, root cause and fix. Every step lands on a timeline.
3. **Spare parts with a real ledger** — a part is consumed *on a work order*, in one transaction. Stock can never go below zero, however many people grab the last one at the same moment.
4. **Downtime insights** — lost minutes per machine as a Pareto chart ("4 of 9 machines cause 87% of the downtime"), by cause, and day by day; mean time to repair.
5. **Roles** — technicians and supervisors, enforced on the server.

**The distinguishing feature: the shift handover.** Pick a shift and Turs writes the sheet from the database: downtime *inside that shift's window*, what was reported, what was closed, what is still open and carried over, which parts left the shelf, plus free notes for the next crew. A stoppage that starts at 21:30 and ends at 23:00 gives 30 minutes to the afternoon shift and 60 to the night shift.

## Tech stack

| Layer | Choice |
| --- | --- |
| Web | React 19, TypeScript 6, Vite 8, React Router 7, TanStack Query 5, hand-written CSS (logical properties, `light-dark()`), Lucide icons |
| API | Node.js 22, Express 5, Zod 4, `pg` (parameterised SQL, no ORM) |
| Data | PostgreSQL 16 — plain SQL migrations, constraints, partial unique index, SQL functions |
| Tests | Vitest 5, Supertest (API against a real database), Testing Library, Playwright-core + axe-core (local browser script) |
| Tooling | ESLint 9 + typescript-eslint, Prettier, GitHub Actions |

Exact versions are pinned in `package-lock.json`.

## Run it locally

**You need:** Node.js ≥ 22.12 and PostgreSQL 14 or newer (developed and tested on 16.15).

```bash
git clone https://github.com/sami1507/turs-maintenance-tracker.git
cd turs-maintenance-tracker
npm ci
```

### 1. Create the databases

With an existing PostgreSQL (adjust the superuser to yours):

```bash
psql -U postgres -c "create role turs login password 'change-me' createdb"
psql -U postgres -c "create database turs_dev owner turs"
psql -U postgres -c "create database turs_test owner turs"
```

Or with Docker (starts PostgreSQL 16 on port 5432 with both databases; this path was not verified in the environment the project was built in — see NOTES.md):

```bash
docker compose up -d db
```

### 2. Configure

```bash
cp .env.example .env      # then set the password you chose in both URLs
```

### 3. Build the schema and load the demo plant

```bash
npm run db:migrate        # applies server/migrations/*.sql in order
npm run db:seed           # 2 lines, 11 machines, 14 parts, 4 people, ~50 work orders over the last 30 days
```

`npm run db:reset` drops everything and does both again — that is how to start from zero at any time. Seed text is Arabic by default; set `SEED_LOCALE=en` for English names and fault descriptions.

### 4. Start

```bash
npm run dev               # API on :4000, web on http://localhost:5173
```

or, as a single process serving the built web app:

```bash
npm run build && npm start   # http://localhost:4000
```

### Demo accounts

With `DEMO_MODE=true` (the default in `.env.example`) the sign-in page has two one-click buttons. The same accounts also work with the password you set in `SEED_PASSWORD`:

| Email | Role |
| --- | --- |
| `supervisor@turs.demo` | Supervisor |
| `omar@turs.demo`, `yousef@turs.demo`, `rami@turs.demo` | Technician |

All people, machines, faults and part numbers in the seed are invented.

## Checks

```bash
npm run check             # format check, lint, type check, all tests, production build
```

or one at a time: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`.

- **API tests** (`server/tests`, 41 tests) run against the real database in `TEST_DATABASE_URL` — never the development one — and rebuild its schema from the migrations. They cover sign-in and sessions, permissions, the work-order lifecycle, the one-stoppage-per-machine rule, stock under concurrent requests, the shift window maths (including a daylight-saving night), the Pareto numbers, and the seed's consistency.
- **Web tests** (`web/src/**/*.test.*`, 28 tests) cover formatting, dictionary parity between the two languages, form validation, the sign-in page and the Pareto chart.
- **Browser script** (needs a local Chrome; set `CHROME_PATH` if it is not found). Start the app first (`npm run build && npm start`):

  ```bash
  node scripts/e2e.mjs            # the full journey: report → pick up → note → part → close → stock → handover
  node scripts/e2e.mjs --a11y     # axe-core on every screen, English/light and Arabic/dark
  node scripts/e2e.mjs --shots=en # regenerate README screenshots
  ```

  The journey writes data; run `npm run db:reset` afterwards. This script is not part of CI.

GitHub Actions (`.github/workflows/ci.yml`) runs the format check, lint, type check, both test suites against a PostgreSQL 16 service, the build, then migrates and seeds an empty database and smoke-tests the built app. It uses no secrets.

## How it is put together

```
web/ (React SPA)  ──fetch /api──▶  server/ (Express)  ──parameterised SQL──▶  PostgreSQL
   pages, components                 routes → Zod validation                    tables + constraints
   TanStack Query cache              auth: session cookie + roles               SQL functions for shifts
   i18n (ar/en), RTL/LTR             transactions for multi-step writes         migrations, seed
```

```
server/
  migrations/        0001_core_schema.sql, 0002_shift_handover.sql
  src/
    config.ts        environment parsing (Zod); tests are forced onto TEST_DATABASE_URL
    db.ts            pool, query helpers, tx()
    auth/            scrypt password hashing, opaque sessions, role guards
    routes/          auth, machines (floor), workOrders, parts, insights, handover
    lib/             migrate runner, seed, errors, validation
    cli/             db:migrate, db:seed, db:reset
  tests/             API + SQL tests
web/
  src/
    lib/             api client, i18n + dictionary, formatting, form validation, theme
    components/      shell, dialog, fields, Pareto chart, report/machine dialogs
    pages/           Floor, Faults, Work order, Parts, Insights, Handover, Sign in
    styles/          tokens → base → components → pages
scripts/e2e.mjs      browser journey, accessibility scan, screenshots
```

Design decisions worth knowing:

- **The database is the referee.** The API checks rules first to give good error messages, but the rules that matter are constraints, so a bug or a second writer cannot break them (see below).
- **No ORM.** A dozen hand-written, parameterised queries are easier to read and review here than a mapping layer, and the interesting parts (overlap clamping, window functions) are SQL anyway.
- **Sessions, not JWTs.** A random token in an `HttpOnly`, `SameSite=Lax` cookie; only its SHA-256 digest is stored. Logging out or deactivating a user takes effect immediately.
- **Same origin.** Vite proxies `/api` in development and Express serves the built app in production mode, so there is no CORS surface.

## Data model

```mermaid
erDiagram
  lines ||--o{ machines : has
  machines ||--o{ work_orders : "breaks down in"
  users ||--o{ work_orders : "reports / is assigned"
  work_orders ||--o{ work_order_events : "timeline"
  work_orders ||--o{ stock_movements : "consumes parts via"
  parts ||--o{ stock_movements : "ledger"
  users ||--o{ sessions : "signs in with"
  users ||--o{ handover_notes : writes

  machines { bigint id PK
             text code UK
             text criticality
             boolean is_active }
  work_orders { bigint id PK
                text status "open | in_progress | done"
                text priority
                boolean stops_line
                text category
                timestamptz reported_at
                timestamptz resolved_at }
  parts { bigint id PK
          text sku UK
          integer stock_qty "CHECK >= 0"
          integer min_qty }
  stock_movements { bigint id PK
                    text reason "initial | restock | adjust | consume"
                    integer delta
                    integer balance_after "CHECK >= 0" }
```

Rules the database enforces on its own:

| Rule | How |
| --- | --- |
| A machine cannot be "down" twice at once | partial unique index on `work_orders (machine_id) where stops_line and status <> 'done'` |
| Stock never goes negative | `CHECK (stock_qty >= 0)` on `parts`, plus an atomic `update … where stock_qty >= $qty` |
| Every stock change is on the ledger, and consumption names its work order | `stock_movements` with `CHECK ((reason = 'consume') = (work_order_id is not null))` |
| "Done" always has a close time and a cause category; work in progress always has an assignee | `CHECK` constraints on `work_orders` |
| Emails are unique regardless of case | unique index on `lower(email)` |

SQL functions (migration `0002`): `shift_window(date, shift, tz)` turns "afternoon shift of 30 Nov" into an exact `tstzrange` using local wall-clock times (correct across daylight-saving changes), `shift_at(tz, now)` finds the running shift, and `overlap_minutes(…)` clamps a stoppage to a window. Every foreign key column is indexed; a test fails if one is not.

## API

All routes are under `/api`, speak JSON, and (except the first three) need a session. Requests that change data must send `X-Turs-Client: web`. Errors look like `{ "error": { "code": "insufficient_stock", "message": "…", "available": 2 } }`; the web app translates by `code`.

| Method & path | Who | What |
| --- | --- | --- |
| `GET /health`, `GET /meta` | public | liveness; demo mode, plant time zone |
| `POST /auth/login`, `POST /auth/demo`¹, `POST /auth/logout`, `GET /auth/me` | — | session handling (login is rate-limited) |
| `GET /floor` | any | lines → machines with their active stoppage and open-job count |
| `POST /machines`, `PATCH /machines/:id` | supervisor | add, rename, re-rate or retire a machine |
| `GET /users` | any | people, for the assignment picker |
| `GET /work-orders?status=&mine=&q=&machineId=` | any | list, most urgent first |
| `POST /work-orders` | any | report a fault (`409 machine_already_down` if a stoppage is already open) |
| `GET /work-orders/:id` | any | order + timeline + parts used |
| `POST /work-orders/:id/claim` | any | take an open order |
| `POST /work-orders/:id/assign` | supervisor | hand it to someone |
| `POST /work-orders/:id/notes` | any | add a note |
| `POST /work-orders/:id/parts` | assignee or supervisor | consume a part (`409 insufficient_stock`) |
| `POST /work-orders/:id/resolve` | assignee or supervisor | close with category, root cause, fix |
| `GET /parts?q=&low=`, `GET /parts/:id/movements` | any | shelf and ledger |
| `POST /parts`, `POST /parts/:id/stock` | supervisor | new part; receive stock or correct a count |
| `GET /insights?days=` | any | KPIs, Pareto by machine, by cause, per day |
| `GET /handover?date=&shift=`, `POST /handover/notes` | any | shift sheet; notes only on the running shift |

¹ exists only when `DEMO_MODE=true`.

## Languages, direction and accessibility

- Arabic and English for every string; the dictionary test fails if a key or placeholder is missing in either language. Machines, lines and parts carry both names; text people type (fault titles, notes) is shown as written.
- Layout uses CSS logical properties, so it mirrors with `dir`. Codes, quantities and clocks are isolated left-to-right; dates are composed by hand to avoid the bidi marks that scramble "30/11" inside Arabic text. Charts keep a left-to-right axis in both languages on purpose.
- Light and dark schemes follow the system and can be pinned from the preferences; the choice is applied before first paint.
- Dialogs are native `<dialog>` elements; forms report errors next to the field, in the app's language; motion is disabled under `prefers-reduced-motion`. The axe-core scan in `scripts/e2e.mjs --a11y` reports no violations on any screen in either scheme (automated checks only — no screen-reader testing was done).

## Credits

- Typeface: [IBM Plex](https://github.com/IBM/plex) Sans, Sans Arabic and Mono (SIL Open Font License 1.1), self-hosted through [Fontsource](https://fontsource.org).
- Icons: [Lucide](https://lucide.dev) (ISC).
- The gear mark, favicon and all UI artwork are original and drawn in code.

Licensed under the [MIT License](LICENSE).

---

## ملخص بالعربية

**تُرس** نظام صغير لمتابعة الأعطال وزمن التوقف وقطع الغيار في خطوط الإنتاج الصغيرة، بواجهة عربية وإنجليزية كاملة (RTL/LTR).

**المشكلة:** في المصانع الصغيرة تُسجَّل الأعطال في دفتر ورقي أو مجموعة واتساب، فلا يعرف أحد بدقة كم توقفت كل آلة، ولا أين ذهبت قطع الغيار، وتضيع المعلومات بين وردية وأخرى.

**الحل:**

- **لوحة الخطوط:** كل آلة ببطاقة ومصباح حالة، والآلة المتوقفة تظهر بشريط تحذير وعدّاد توقف حيّ.
- **بلاغات الأعطال وأوامر العمل:** بلاغ ← استلام أو إسناد ← ملاحظات ← قطع ← إغلاق بتصنيف السبب والسبب الجذري والإصلاح، مع سجلّ زمني لكل خطوة.
- **قطع الغيار:** القطعة تُسحب من المخزون داخل أمر العمل في معاملة واحدة، وقاعدة البيانات تمنع نزول المخزون تحت الصفر حتى مع الطلبات المتزامنة.
- **التحليل:** مخطط باريتو يبيّن أي الآلات تسبّب معظم زمن التوقف، مع التوزيع حسب السبب ومتوسط زمن الإصلاح.
- **الأدوار:** فنّي ومشرف، والصلاحيات مطبّقة في الخادم.
- **الميزة المميِّزة — تسليم الوردية:** ورقة تسليم تُكتب من البيانات: زمن التوقف داخل نافذة الوردية بالضبط، وما بُلّغ عنه وما أُغلق وما رُحّل، والقطع المسحوبة، وملاحظات للفريق القادم.

**التقنيات:** React + TypeScript للواجهة، Node.js + TypeScript (Express) للخادم، PostgreSQL للبيانات مع migrations وقيود وفهارس ودوال SQL.

**التشغيل باختصار:** `npm ci` ثم إنشاء قاعدتي البيانات ونسخ `.env.example` إلى `.env`، ثم `npm run db:migrate` و`npm run db:seed` و`npm run dev`. التفاصيل في قسم [Run it locally](#run-it-locally)، ونتائج الفحص الفعلية في [PROGRESS.md](PROGRESS.md)، والحدود المعروفة في [NOTES.md](NOTES.md).

**الحالة:** مشروع بورتفوليو يعمل محليًا ببيانات تجريبية مصطنعة. ليس جاهزًا للإنتاج، وغير منشور على الإنترنت.
