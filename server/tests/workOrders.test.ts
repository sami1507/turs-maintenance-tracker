import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { query } from '../src/db.js';
import { Client, closeDb, freshSchema, loadFixture, report, type Fixture } from './helpers.js';

let fx: Fixture;
let techA: Client;
let techB: Client;
let supervisor: Client;

beforeAll(freshSchema);
beforeEach(async () => {
  fx = await loadFixture();
  [techA, techB, supervisor] = await Promise.all([
    Client.as('a@turs.demo'),
    Client.as('b@turs.demo'),
    Client.as('supervisor@turs.demo'),
  ]);
});
afterAll(closeDb);

describe('work-order lifecycle', () => {
  it('goes from report to claim to resolution and keeps a full timeline', async () => {
    const id = await report(supervisor, fx.machineB);

    const floorDown = await techA.get('/api/floor');
    const cartoner = floorDown.body.lines[0].machines.find((m: { code: string }) => m.code === 'CT-03');
    expect(cartoner.activeStop).toMatchObject({ workOrderId: id, status: 'open' });
    expect(cartoner.openOrders).toBe(1);

    const claimed = await techA.post(`/api/work-orders/${id}/claim`);
    expect(claimed.status).toBe(200);
    expect(claimed.body.workOrder).toMatchObject({ status: 'in_progress', assignee: { id: fx.techA } });

    await techA.post(`/api/work-orders/${id}/notes`, { note: 'Three cracked cups on the left row.' });
    const resolved = await techA.post(`/api/work-orders/${id}/resolve`, {
      category: 'pneumatic',
      rootCause: 'Cracked vacuum cups',
      resolution: 'Replaced the cups and cleaned the filter',
    });
    expect(resolved.status).toBe(200);
    expect(resolved.body.workOrder).toMatchObject({ status: 'done', category: 'pneumatic' });
    expect(resolved.body.workOrder.resolvedAt).toBeTruthy();
    expect(resolved.body.events.map((e: { kind: string }) => e.kind)).toEqual([
      'reported',
      'claimed',
      'note',
      'resolved',
    ]);

    const floorUp = await techA.get('/api/floor');
    expect(
      floorUp.body.lines[0].machines.find((m: { code: string }) => m.code === 'CT-03').activeStop,
    ).toBeNull();
  });

  it('lets only one person claim an open order', async () => {
    const id = await report(supervisor, fx.machineA);
    const [first, second] = await Promise.all([
      techA.post(`/api/work-orders/${id}/claim`),
      techB.post(`/api/work-orders/${id}/claim`),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const loser = first.status === 409 ? first : second;
    expect(loser.body.error.code).toBe('not_open');
  });

  it('validates new reports and rejects retired or unknown machines', async () => {
    const bad = await techA.post('/api/work-orders', {
      machineId: fx.machineA,
      title: 'x',
      priority: 'urgent',
    });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(['priority', 'title']);

    expect((await techA.post('/api/work-orders', { machineId: 9999, title: 'Belt slipping' })).status).toBe(
      404,
    );

    await query('update machines set is_active = false where id = $1', [fx.machineC]);
    const retired = await techA.post('/api/work-orders', { machineId: fx.machineC, title: 'Belt slipping' });
    expect(retired.status).toBe(409);
    expect(retired.body.error.code).toBe('machine_inactive');
  });
});

describe('one stoppage per machine', () => {
  it('refuses a second open stoppage and points to the existing one', async () => {
    const first = await report(techA, fx.machineA);
    const dup = await techB.post('/api/work-orders', {
      machineId: fx.machineA,
      title: 'Machine stopped again',
      stopsLine: true,
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'machine_already_down', workOrderId: first });

    // Non-stopping jobs and other machines are unaffected.
    expect(
      await report(techB, fx.machineA, { stopsLine: false, title: 'Guard door rattles' }),
    ).toBeGreaterThan(first);
    expect(await report(techB, fx.machineB)).toBeGreaterThan(first);
  });

  it('is enforced by the database itself, not just the API', async () => {
    await report(techA, fx.machineA);
    await expect(
      query(
        `insert into work_orders (machine_id, title, stops_line, reported_by)
         values ($1, 'Bypassing the API', true, $2)`,
        [fx.machineA, fx.techA],
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'work_orders_one_active_stop_per_machine' });
  });

  it('allows a new stoppage once the previous one is resolved', async () => {
    const id = await report(techA, fx.machineA);
    await techA.post(`/api/work-orders/${id}/claim`);
    await techA.post(`/api/work-orders/${id}/resolve`, {
      category: 'sensor',
      rootCause: 'Dirty lens',
      resolution: 'Cleaned and realigned',
    });
    expect(await report(techA, fx.machineA)).toBeGreaterThan(id);
  });
});

describe('permissions', () => {
  it('keeps other technicians out of an assigned order but lets the supervisor in', async () => {
    const id = await report(supervisor, fx.machineA);
    await techA.post(`/api/work-orders/${id}/claim`);
    const fix = { category: 'mechanical', rootCause: 'Stretched belt', resolution: 'Retensioned the belt' };

    const intruder = await techB.post(`/api/work-orders/${id}/resolve`, fix);
    expect(intruder.status).toBe(403);
    expect(intruder.body.error.code).toBe('not_assignee');
    expect((await techB.post(`/api/work-orders/${id}/parts`, { partId: fx.cups, qty: 1 })).status).toBe(403);
    // Anyone on the floor may still leave a note.
    expect(
      (await techB.post(`/api/work-orders/${id}/notes`, { note: 'Spare belt is on shelf B2.' })).status,
    ).toBe(201);

    expect((await supervisor.post(`/api/work-orders/${id}/resolve`, fix)).status).toBe(200);
  });

  it('requires an order to be picked up before it can be resolved', async () => {
    const id = await report(supervisor, fx.machineA);
    const res = await techA.post(`/api/work-orders/${id}/resolve`, {
      category: 'other',
      rootCause: 'Unknown',
      resolution: 'Restarted',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('not_in_progress');
  });

  it('reserves assignment and machine management for supervisors', async () => {
    const id = await report(techA, fx.machineA);
    expect((await techA.post(`/api/work-orders/${id}/assign`, { userId: fx.techB })).status).toBe(403);
    const assigned = await supervisor.post(`/api/work-orders/${id}/assign`, { userId: fx.techB });
    expect(assigned.body.workOrder).toMatchObject({ status: 'in_progress', assignee: { id: fx.techB } });
    expect(assigned.body.events.at(-1)).toMatchObject({ kind: 'assigned', meta: { assigneeId: fx.techB } });

    const machine = { lineId: fx.line, code: 'lb-04', nameAr: 'ملصقة العبوات', nameEn: 'Labeller' };
    expect((await techA.post('/api/machines', machine)).status).toBe(403);
    expect((await supervisor.post('/api/machines', machine)).status).toBe(201);
    const dup = await supervisor.post('/api/machines', machine);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('duplicate');

    // A machine with open work cannot be retired.
    const retire = await supervisor.patch(`/api/machines/${fx.machineA}`, { isActive: false });
    expect(retire.status).toBe(409);
    expect(retire.body.error.code).toBe('machine_has_open_orders');
  });
});

describe('listing and search', () => {
  it('filters by status, assignee and text, treating wildcards literally', async () => {
    const a = await report(techA, fx.machineA, { title: 'Print mark not detected', priority: 'medium' });
    const b = await report(techA, fx.machineB, {
      title: 'Reject rate at 100% after changeover',
      priority: 'critical',
    });
    await techA.post(`/api/work-orders/${a}/claim`);
    await techA.post(`/api/work-orders/${a}/resolve`, {
      category: 'sensor',
      rootCause: 'Dirty lens',
      resolution: 'Cleaned the lens',
    });
    await techB.post(`/api/work-orders/${b}/claim`);

    const ids = async (qs: string) =>
      (await techB.get(`/api/work-orders?${qs}`)).body.workOrders.map((w: { id: number }) => w.id);
    expect(await ids('')).toEqual([b]); // default: unresolved only
    expect(await ids('status=done')).toEqual([a]);
    expect(await ids('status=all')).toEqual([b, a]); // unresolved first
    expect(await ids('status=all&mine=true')).toEqual([b]);
    expect(await ids('status=all&q=ct-03')).toEqual([b]); // machine code, case-insensitive
    expect(await ids(`status=all&q=${encodeURIComponent('100%')}`)).toEqual([b]);
    expect(await ids(`status=all&q=${encodeURIComponent('%')}`)).toEqual([b]); // not "match everything"
    expect((await techB.get('/api/work-orders?status=bogus')).status).toBe(400);
  });

  it('answers 404 for unknown orders and routes', async () => {
    expect((await techA.get('/api/work-orders/424242')).status).toBe(404);
    expect((await techA.get('/api/work-orders/abc')).status).toBe(400);
    expect((await techA.get('/api/nope')).status).toBe(404);
  });
});
