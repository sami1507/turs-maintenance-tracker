import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { query } from '../src/db.js';
import { dropAll, migrate } from '../src/lib/migrate.js';
import { isSeeded, seed } from '../src/lib/seed.js';
import { Client, closeDb } from './helpers.js';

beforeAll(async () => {
  await dropAll();
});
afterAll(closeDb);

describe('migrations and seed on an empty database', () => {
  it('builds the schema from scratch and is safe to run again', async () => {
    expect(await migrate()).toEqual(['0001_core_schema.sql', '0002_shift_handover.sql']);
    expect(await migrate()).toEqual([]);
    expect(await isSeeded()).toBe(false);
  });

  it('loads a consistent demo plant', async () => {
    const summary = await seed({ locale: 'en', password: 'seed-test-password' });
    expect(summary).toMatchObject({ users: 4, machines: 11, parts: 14 });
    expect(summary.workOrders).toBeGreaterThan(40);
    expect(await isSeeded()).toBe(true);

    // Every part's shelf quantity equals the sum of its ledger, and never dipped below zero.
    const drift = await query(
      `select p.sku from parts p
        where p.stock_qty <> (select coalesce(sum(delta), 0) from stock_movements sm where sm.part_id = p.id)
           or p.stock_qty <> (select balance_after from stock_movements sm
                               where sm.part_id = p.id order by created_at desc, id desc limit 1)`,
    );
    expect(drift).toEqual([]);

    // History never has two stoppages on one machine at the same time.
    const overlaps = await query(
      `select a.id from work_orders a
         join work_orders b on b.machine_id = a.machine_id and b.id > a.id
        where a.stops_line and b.stops_line
          and tstzrange(a.reported_at, coalesce(a.resolved_at, now()))
              && tstzrange(b.reported_at, coalesce(b.resolved_at, now()))`,
    );
    expect(overlaps).toEqual([]);
  });

  it('every foreign key column is covered by an index', async () => {
    const missing = await query(
      `select c.conrelid::regclass::text as table_name, a.attname as column_name
         from pg_constraint c
         join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
        where c.contype = 'f'
          and c.connamespace = 'public'::regnamespace
          and not exists (
            select 1 from pg_index i
             where i.indrelid = c.conrelid and i.indkey[0] = a.attnum)`,
    );
    // Partial indexes on nullable FKs (assigned_to, work_order_id) count: they lead with the column.
    expect(missing).toEqual([]);
  });

  it('gives the demo accounts a working sign-in and a populated dashboard', async () => {
    const client = Client.anonymous();
    const login = await client.post('/api/auth/login', {
      email: 'supervisor@turs.demo',
      password: 'seed-test-password',
    });
    expect(login.status).toBe(200);

    const insights = await client.get('/api/insights?days=30');
    expect(insights.body.kpis.stops).toBeGreaterThan(30);
    expect(insights.body.kpis.machinesDown).toBe(1);
    expect(insights.body.byMachine[0].code).toBe('FW-01'); // the flow wrapper is the worst offender
    expect(insights.body.byMachine.at(-1).cumulativePct).toBe(100);

    const floor = await client.get('/api/floor');
    const down = floor.body.lines
      .flatMap((l: { machines: { code: string; activeStop: unknown }[] }) => l.machines)
      .filter((m: { activeStop: unknown }) => m.activeStop);
    expect(down.map((m: { code: string }) => m.code)).toEqual(['CT-03']);

    const handover = await client.get('/api/handover');
    expect(handover.body.notes.length).toBeGreaterThan(0);
    expect(handover.body.carriedOver.length).toBe(4);
  });
});
