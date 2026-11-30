import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { query } from '../src/db.js';
import { Client, closeDb, freshSchema, loadFixture, report, type Fixture } from './helpers.js';

let fx: Fixture;
let techA: Client;
let supervisor: Client;

beforeAll(freshSchema);
beforeEach(async () => {
  fx = await loadFixture();
  [techA, supervisor] = await Promise.all([Client.as('a@turs.demo'), Client.as('supervisor@turs.demo')]);
});
afterAll(closeDb);

const stockOf = async (partId: number) =>
  (await query<{ stock_qty: number }>('select stock_qty from parts where id = $1', [partId]))[0]!.stock_qty;
const count = async (table: string) =>
  (await query<{ n: number }>(`select count(*) as n from ${table}`))[0]!.n;

/** An order that techA has picked up, ready to receive parts. */
async function orderInProgress(machineId = fx.machineA): Promise<number> {
  const id = await report(supervisor, machineId);
  await techA.post(`/api/work-orders/${id}/claim`);
  return id;
}

describe('using a spare part on a work order', () => {
  it('takes it off the shelf, writes the ledger and the timeline in one go', async () => {
    const id = await orderInProgress();
    const res = await techA.post(`/api/work-orders/${id}/parts`, { partId: fx.cups, qty: 3 });
    expect(res.status).toBe(201);
    expect(res.body.partsUsed).toEqual([expect.objectContaining({ sku: 'VAC-CUP-30', qty: 3 })]);
    expect(res.body.events.at(-1)).toMatchObject({ kind: 'part_used', meta: { sku: 'VAC-CUP-30', qty: 3 } });

    expect(await stockOf(fx.cups)).toBe(2);
    const [movement] = await query('select * from stock_movements');
    expect(movement).toMatchObject({ reason: 'consume', delta: -3, balance_after: 2, work_order_id: id });

    // 2 left with a minimum of 2: the part now shows up as low stock.
    const low = await techA.get('/api/parts?low=true');
    expect(low.body.parts.map((p: { sku: string }) => p.sku)).toContain('VAC-CUP-30');
  });

  it('refuses to go below zero and leaves no trace of the failed attempt', async () => {
    const id = await orderInProgress();
    const eventsBefore = await count('work_order_events');
    const res = await techA.post(`/api/work-orders/${id}/parts`, { partId: fx.cups, qty: 6 });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'insufficient_stock', available: 5, requested: 6 });
    expect(await stockOf(fx.cups)).toBe(5);
    expect(await count('stock_movements')).toBe(0);
    expect(await count('work_order_events')).toBe(eventsBefore);
  });

  it('never oversells when several technicians grab the last parts at once', async () => {
    // 5 cups on the shelf; 3 orders on 3 machines each try to take 1 cup, 3 times over.
    const orders = await Promise.all([
      orderInProgress(fx.machineA),
      orderInProgress(fx.machineB),
      orderInProgress(fx.machineC),
    ]);
    const attempts = [...orders, ...orders, ...orders].map((id) =>
      techA.post(`/api/work-orders/${id}/parts`, { partId: fx.cups, qty: 1 }),
    );
    const statuses = (await Promise.all(attempts)).map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(5);
    expect(statuses.filter((s) => s === 409)).toHaveLength(4);

    expect(await stockOf(fx.cups)).toBe(0);
    const [ledger] = await query<{ n: number; total: number; lowest: number }>(
      'select count(*) as n, sum(delta) as total, min(balance_after) as lowest from stock_movements',
    );
    expect(ledger).toEqual({ n: 5, total: -5, lowest: 0 });
  });

  it('is backed by a CHECK constraint that no code path can bypass', async () => {
    await expect(query('update parts set stock_qty = -1 where id = $1', [fx.cups])).rejects.toMatchObject({
      code: '23514',
      constraint: 'parts_stock_not_negative',
    });
    // The ledger has its own rules: consumption must reference a work order.
    await expect(
      query(
        `insert into stock_movements (part_id, user_id, reason, delta, balance_after)
         values ($1, $2, 'consume', -1, 4)`,
        [fx.cups, fx.techA],
      ),
    ).rejects.toMatchObject({ constraint: 'stock_movements_consume_links_order' });
  });

  it('only works on orders that are in progress', async () => {
    const open = await report(supervisor, fx.machineA);
    const res = await techA.post(`/api/work-orders/${open}/parts`, { partId: fx.cups, qty: 1 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('not_in_progress');
    expect((await techA.post(`/api/work-orders/${open}/parts`, { partId: fx.cups, qty: 0 })).status).toBe(
      400,
    );

    await techA.post(`/api/work-orders/${open}/claim`);
    expect((await techA.post(`/api/work-orders/${open}/parts`, { partId: 9999, qty: 1 })).status).toBe(404);
  });
});

describe('stock management', () => {
  it('is reserved for supervisors', async () => {
    const part = {
      sku: 'BRG-6204-2RS',
      nameAr: 'محمل كروي',
      nameEn: 'Ball bearing',
      minQty: 4,
      initialQty: 10,
    };
    expect((await techA.post('/api/parts', part)).status).toBe(403);
    expect((await techA.post(`/api/parts/${fx.cups}/stock`, { reason: 'restock', delta: 10 })).status).toBe(
      403,
    );

    const created = await supervisor.post('/api/parts', part);
    expect(created.status).toBe(201);
    expect(created.body.part).toMatchObject({ sku: 'BRG-6204-2RS', stockQty: 10, isLow: false });
    const dup = await supervisor.post('/api/parts', part);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('duplicate');
  });

  it('records restocks and count corrections, and still refuses negative stock', async () => {
    const restock = await supervisor.post(`/api/parts/${fx.cups}/stock`, {
      reason: 'restock',
      delta: 20,
      note: 'PO-1182',
    });
    expect(restock.body.part).toMatchObject({ stockQty: 25, isLow: false });
    expect(
      (await supervisor.post(`/api/parts/${fx.cups}/stock`, { reason: 'restock', delta: -5 })).status,
    ).toBe(409);

    const adjust = await supervisor.post(`/api/parts/${fx.cups}/stock`, {
      reason: 'adjust',
      delta: -3,
      note: 'Cycle count',
    });
    expect(adjust.body.part.stockQty).toBe(22);
    const tooMuch = await supervisor.post(`/api/parts/${fx.cups}/stock`, { reason: 'adjust', delta: -23 });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error).toMatchObject({ code: 'insufficient_stock', available: 22 });

    const history = await techA.get(`/api/parts/${fx.cups}/movements`);
    expect(
      history.body.movements.map((m: { reason: string; delta: number; balanceAfter: number }) => [
        m.reason,
        m.delta,
        m.balanceAfter,
      ]),
    ).toEqual([
      ['adjust', -3, 22],
      ['restock', 20, 25],
    ]);
  });

  it('searches by SKU and name', async () => {
    const res = await techA.get('/api/parts?q=knife');
    expect(res.body.parts.map((p: { sku: string }) => p.sku)).toEqual(['KNF-SEAL-FW']);
    expect(res.body.parts[0].isLow).toBe(true); // 1 in stock, minimum 1
  });
});
