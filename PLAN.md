# Plan — Turs (تُرس)

Written before the first line of code; the acceptance criteria below were then used as the checklist. Results are in [PROGRESS.md](PROGRESS.md).

## Problem

Small plants with a few production lines track faults in a paper logbook or a chat group. Nobody can say how long each machine really stood still, spare parts leave the shelf without a trace, and what the night shift learned is gone by morning.

## Who it is for

- **Technician on shift** — needs to see what is down, claim a job, write down what was found, take parts, close the job.
- **Shift supervisor** — needs to assign work, keep stock honest, and know which machines and causes eat the plant's time.

## Core journey

A fault is reported on a machine (stopping it) → a technician picks it up → adds a note → takes a spare part from stock → closes it with a root cause → the supervisor sees the downtime on the insights page and the shift handover lists it.

## Scope

Features (all wired from the interface to PostgreSQL):

1. Floor board: lines → machines, live status and downtime clock.
2. Fault reports and work orders with a timeline (report, claim/assign, notes, parts, close).
3. Spare-parts inventory with a ledger; consumption only through a work order.
4. Downtime insights: Pareto by machine, by cause, per day, MTTR.
5. Sign-in with two roles (technician, supervisor), enforced on the server.

Distinguishing feature: **shift handover generated from the data**, with downtime clamped to the shift's time window.

Out of scope for this version: user management screens, reopening closed orders, preventive-maintenance schedules, notifications, file attachments, multi-plant support, deployment.

## Technology (rotation slot A: web)

React + TypeScript (Vite) · Node.js + TypeScript (Express) · PostgreSQL. Monorepo with npm workspaces (`server`, `web`). Plain SQL migrations, no ORM.

## Acceptance criteria

| # | Criterion |
| --- | --- |
| 1 | From a clean clone, following the README yields a running app with demo data. |
| 2 | Schema is created only by migrations; `db:reset` rebuilds an empty database; seed loads a consistent demo plant. |
| 3 | The core journey works in a real browser and its data is in PostgreSQL after restarting the database and the app. |
| 4 | A machine can have at most one open stoppage — enforced by the database, surfaced as a clear message. |
| 5 | Stock cannot go below zero, including under concurrent requests; every change is on the ledger. |
| 6 | Technicians cannot manage stock or machines, or work on orders assigned to someone else; supervisors can. Checked by API tests. |
| 7 | Handover downtime is clamped to the shift window; shift windows are correct across a daylight-saving change. |
| 8 | Arabic and English for every string; RTL and LTR layouts both work; language and theme choices persist. |
| 9 | Loading, empty, error and success states exist on every screen; forms validate with messages in the app's language. |
| 10 | Usable at phone, tablet and desktop widths; light and dark schemes; no axe-core violations. |
| 11 | Format check, lint, type check, tests and build all pass locally; a CI workflow runs the same without secrets. |
| 12 | No secrets in the repository; `.env.example` documents every variable. |
