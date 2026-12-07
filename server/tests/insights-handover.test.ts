import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { one, query } from '../src/db.js';
import { Client, closeDb, freshSchema, loadFixture, type Fixture } from './helpers.js';

const TZ = 'Asia/Jerusalem';
let fx: Fixture;
let tech: Client;

beforeAll(freshSchema);
beforeEach(async () => {
  fx = await loadFixture();
  tech = await Client.as('a@turs.demo');
});
afterAll(closeDb);

/** Insert a resolved (or still running) stoppage with explicit timestamps. */
async function stop(machineId: number, reportedAt: string, minutes: number | null, category = 'mechanical') {
  await query(
    `insert into work_orders
       (machine_id, title, status, stops_line, category, reported_by, assigned_to,
        reported_at, started_at, resolved_at)
     select $1, 'Seeded stoppage', case when $3::int is null then 'in_progress' else 'done' end, true,
            case when $3::int is null then null else $4 end, $5, $5,
            t, t, t + make_interval(mins => $3::int)
       from (select $2::timestamptz as t) as x`,
    [machineId, reportedAt, minutes, category, fx.techA],
  );
}

describe('shift helpers in SQL', () => {
  const windowOf = (date: string, shift: string) =>
    one<{ from_local: string; to_local: string; hours: number }>(
      `select to_char(lower(r) at time zone $3, 'YYYY-MM-DD HH24:MI') as from_local,
              to_char(upper(r) at time zone $3, 'YYYY-MM-DD HH24:MI') as to_local,
              extract(epoch from upper(r) - lower(r)) / 3600 as hours
         from shift_window($1::date, $2, $3) as r`,
      [date, shift, TZ],
    );

  it('maps each shift to its local wall-clock window', async () => {
    expect(await windowOf('2026-11-30', 'morning')).toEqual({
      from_local: '2026-11-30 06:00',
      to_local: '2026-11-30 14:00',
      hours: 8,
    });
    expect(await windowOf('2026-11-30', 'afternoon')).toMatchObject({
      from_local: '2026-11-30 14:00',
      hours: 8,
    });
    expect(await windowOf('2026-11-30', 'night')).toEqual({
      from_local: '2026-11-30 22:00',
      to_local: '2026-12-01 06:00',
      hours: 8,
    });
  });

  it('keeps wall-clock boundaries across daylight-saving changes', async () => {
    // Clocks go back on 25 Oct 2026 in Israel: that night shift really lasts 9 hours.
    expect(await windowOf('2026-10-24', 'night')).toEqual({
      from_local: '2026-10-24 22:00',
      to_local: '2026-10-25 06:00',
      hours: 9,
    });
  });

  it('finds the shift for a moment, giving the small hours to the previous night', async () => {
    const at = (iso: string) =>
      one(`select to_char(shift_date, 'YYYY-MM-DD') as d, shift from shift_at($1, $2::timestamptz)`, [
        TZ,
        iso,
      ]);
    expect(await at('2026-11-30T06:00:00+02')).toEqual({ d: '2026-11-30', shift: 'morning' });
    expect(await at('2026-11-30T13:59:59+02')).toEqual({ d: '2026-11-30', shift: 'morning' });
    expect(await at('2026-11-30T14:00:00+02')).toEqual({ d: '2026-11-30', shift: 'afternoon' });
    expect(await at('2026-11-30T22:00:00+02')).toEqual({ d: '2026-11-30', shift: 'night' });
    expect(await at('2026-12-01T02:30:00+02')).toEqual({ d: '2026-11-30', shift: 'night' });
  });

  it('clamps an interval to a window', async () => {
    const overlap = (a: string, b: string, f: string, t: string) =>
      one<{ m: number }>(
        `select overlap_minutes($1::timestamptz, $2::timestamptz, $3::timestamptz, $4::timestamptz) as m`,
        [a, b, f, t],
      ).then((r) => r!.m);
    const day = '2026-11-30T';
    expect(await overlap(`${day}10:00Z`, `${day}11:00Z`, `${day}09:00Z`, `${day}12:00Z`)).toBe(60); // inside
    expect(await overlap(`${day}08:30Z`, `${day}09:20Z`, `${day}09:00Z`, `${day}12:00Z`)).toBe(20); // starts before
    expect(await overlap(`${day}11:45Z`, `${day}13:00Z`, `${day}09:00Z`, `${day}12:00Z`)).toBe(15); // ends after
    expect(await overlap(`${day}06:00Z`, `${day}07:00Z`, `${day}09:00Z`, `${day}12:00Z`)).toBe(0); // outside
  });
});

describe('downtime insights', () => {
  it('ranks machines by lost minutes with a cumulative share (Pareto)', async () => {
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    await stop(fx.machineA, ago(30), 60, 'sensor');
    await stop(fx.machineA, ago(50), 30, 'mechanical');
    await stop(fx.machineB, ago(40), 25, 'pneumatic');
    await stop(fx.machineC, ago(20), 5, 'sensor');
    // Ten days back: outside a 7-day view, inside a 30-day one.
    await stop(fx.machineC, ago(240), 500, 'electrical');

    const res = await tech.get('/api/insights?days=7');
    expect(res.status).toBe(200);
    expect(res.body.kpis).toMatchObject({ downtimeMinutes: 120, stops: 4, mttrMinutes: 30 });
    expect(
      res.body.byMachine.map((m: { code: string; minutes: number; stops: number; cumulativePct: number }) => [
        m.code,
        m.minutes,
        m.stops,
        m.cumulativePct,
      ]),
    ).toEqual([
      ['FW-01', 90, 2, 75],
      ['CT-03', 25, 1, 95.8],
      ['MW-02', 5, 1, 100],
    ]);
    expect(res.body.byCategory).toEqual([
      { category: 'sensor', minutes: 65, stops: 2 },
      { category: 'mechanical', minutes: 30, stops: 1 },
      { category: 'pneumatic', minutes: 25, stops: 1 },
    ]);
    expect(res.body.daily).toHaveLength(7);
    expect(res.body.daily.reduce((sum: number, d: { minutes: number }) => sum + d.minutes, 0)).toBe(120);

    const month = await tech.get('/api/insights?days=30');
    expect(month.body.kpis.downtimeMinutes).toBe(620);
    expect(month.body.byMachine[0]).toMatchObject({ code: 'MW-02', minutes: 505 });
  });

  it('counts a running stoppage up to now and reports live floor state', async () => {
    await stop(fx.machineA, new Date(Date.now() - 45 * 60_000).toISOString(), null);
    // "Last 1 day" starts at the plant's midnight, so in the first 45 minutes after midnight part of
    // this stoppage falls before it and the test used to fail. Two days always hold all 45 minutes.
    const res = await tech.get('/api/insights?days=2');
    expect(res.body.kpis.downtimeMinutes).toBeGreaterThanOrEqual(44);
    expect(res.body.kpis.downtimeMinutes).toBeLessThanOrEqual(46);
    expect(res.body.kpis).toMatchObject({
      machinesDown: 1,
      openOrders: 1,
      mttrMinutes: null,
      lowStockParts: 1,
    });
    expect(res.body.byCategory).toEqual([expect.objectContaining({ category: 'unresolved' })]);
  });

  it('returns zeros, not errors, for a plant with no history', async () => {
    const res = await tech.get('/api/insights');
    expect(res.body.kpis).toMatchObject({ downtimeMinutes: 0, stops: 0, mttrMinutes: null });
    expect(res.body.byMachine).toEqual([]);
    expect(res.body.range.days).toBe(30);
    expect((await tech.get('/api/insights?days=0')).status).toBe(400);
  });
});

describe('shift handover', () => {
  it('summarises a past shift, clamping downtime to the shift window', async () => {
    // Afternoon shift of 10 Nov 2026 = 14:00–22:00 local (+02:00).
    await stop(fx.machineA, '2026-11-10T13:40:00+02', 50, 'sensor'); // 30 of its 50 min fall in the shift
    await stop(fx.machineB, '2026-11-10T16:00:00+02', 45, 'pneumatic'); // fully inside
    await stop(fx.machineC, '2026-11-10T21:30:00+02', 90, 'electrical'); // 30 min, then carried over
    await query(
      `insert into handover_notes (shift_date, shift, user_id, note, created_at)
       values ('2026-11-10', 'afternoon', $1, 'Spare contactor is on order.', '2026-11-10T21:50:00+02')`,
      [fx.techA],
    );

    const res = await tech.get('/api/handover?date=2026-11-10&shift=afternoon');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      shiftDate: '2026-11-10',
      shift: 'afternoon',
      isCurrent: false,
      summary: { downtimeMinutes: 105, reported: 2, resolved: 2, carriedOver: 1 },
    });
    expect(res.body.reported.map((o: { machine: { code: string } }) => o.machine.code)).toEqual([
      'CT-03',
      'MW-02',
    ]);
    expect(res.body.resolved.map((o: { machine: { code: string } }) => o.machine.code)).toEqual([
      'FW-01',
      'CT-03',
    ]);
    expect(res.body.carriedOver.map((o: { machine: { code: string } }) => o.machine.code)).toEqual(['MW-02']);
    expect(res.body.notes).toEqual([expect.objectContaining({ note: 'Spare contactor is on order.' })]);

    // The same stoppage shows up on the night shift for its remaining hour.
    const night = await tech.get('/api/handover?date=2026-11-10&shift=night');
    expect(night.body.summary).toMatchObject({
      downtimeMinutes: 60,
      reported: 0,
      resolved: 1,
      carriedOver: 0,
    });
  });

  it('defaults to the running shift and accepts notes only for it', async () => {
    const current = await tech.get('/api/handover');
    expect(current.body.isCurrent).toBe(true);
    const { shiftDate, shift } = current.body;

    const added = await tech.post('/api/handover/notes', {
      note: 'Cartoner vacuum filter needs replacing next stop.',
      date: shiftDate,
      shift,
    });
    expect(added.status).toBe(201);
    const after = await tech.get('/api/handover');
    expect(after.body.notes).toEqual([
      expect.objectContaining({
        note: 'Cartoner vacuum filter needs replacing next stop.',
        userName: 'Omar Saleh',
      }),
    ]);

    const past = await tech.post('/api/handover/notes', {
      note: 'Too late for this one.',
      date: '2026-11-10',
      shift: 'morning',
    });
    expect(past.status).toBe(409);
    expect(past.body.error.code).toBe('shift_closed');
    expect((await tech.get('/api/handover?date=10-11-2026')).status).toBe(400);
  });
});
