import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { currentUser, requireRole, type AuthUser } from '../auth/sessions.js';
import { one, query, tx, type Db } from '../db.js';
import { conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { idParam, optionalText, parse, text } from '../lib/validate.js';

export const workOrdersRouter = Router();

export const CATEGORIES = [
  'mechanical',
  'electrical',
  'pneumatic',
  'sensor',
  'control',
  'material',
  'operator',
  'other',
] as const;

interface OrderRow {
  id: number;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  stops_line: boolean;
  category: string | null;
  root_cause: string | null;
  resolution: string | null;
  reported_at: Date;
  started_at: Date | null;
  resolved_at: Date | null;
  downtime_minutes: number | null;
  machine_id: number;
  machine_code: string;
  machine_name_ar: string;
  machine_name_en: string;
  line_code: string;
  reporter_id: number;
  reporter_name: string;
  assignee_id: number | null;
  assignee_name: string | null;
}

const ORDER_SELECT = `
  select w.id, w.title, w.description, w.priority, w.status, w.stops_line, w.category,
         w.root_cause, w.resolution, w.reported_at, w.started_at, w.resolved_at,
         case when w.stops_line
              then round(extract(epoch from (coalesce(w.resolved_at, now()) - w.reported_at)) / 60)
         end as downtime_minutes,
         m.id as machine_id, m.code as machine_code,
         m.name_ar as machine_name_ar, m.name_en as machine_name_en, l.code as line_code,
         ru.id as reporter_id, ru.full_name as reporter_name,
         au.id as assignee_id, au.full_name as assignee_name
    from work_orders w
    join machines m on m.id = w.machine_id
    join lines l on l.id = m.line_id
    join users ru on ru.id = w.reported_by
    left join users au on au.id = w.assigned_to`;

const toOrder = (r: OrderRow) => ({
  id: r.id,
  title: r.title,
  description: r.description,
  priority: r.priority,
  status: r.status,
  stopsLine: r.stops_line,
  category: r.category,
  rootCause: r.root_cause,
  resolution: r.resolution,
  reportedAt: r.reported_at,
  startedAt: r.started_at,
  resolvedAt: r.resolved_at,
  downtimeMinutes: r.downtime_minutes,
  machine: {
    id: r.machine_id,
    code: r.machine_code,
    nameAr: r.machine_name_ar,
    nameEn: r.machine_name_en,
    lineCode: r.line_code,
  },
  reporter: { id: r.reporter_id, fullName: r.reporter_name },
  assignee: r.assignee_id ? { id: r.assignee_id, fullName: r.assignee_name } : null,
});

const listQuery = z.object({
  status: z.enum(['active', 'open', 'in_progress', 'done', 'all']).default('active'),
  machineId: z.coerce.number().int().positive().optional(),
  mine: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

workOrdersRouter.get('/', async (req, res) => {
  const filters = parse(listQuery, req.query);
  const user = currentUser(req);
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (filters.status === 'active') where.push(`w.status <> 'done'`);
  else if (filters.status !== 'all') add('w.status = ?', filters.status);
  if (filters.machineId) add('w.machine_id = ?', filters.machineId);
  if (filters.mine === 'true') add('w.assigned_to = ?', user.id);
  if (filters.q) {
    // Escape LIKE wildcards so the search text is matched literally.
    const needle = `%${filters.q.replace(/[\\%_]/g, '\\$&')}%`;
    params.push(needle);
    const p = `$${params.length}`;
    where.push(`(w.title ilike ${p} or m.code ilike ${p} or m.name_ar ilike ${p} or m.name_en ilike ${p})`);
  }
  params.push(filters.limit);
  const rows = await query<OrderRow>(
    `${ORDER_SELECT}
      ${where.length ? `where ${where.join(' and ')}` : ''}
      order by (w.status = 'done'),
               case w.priority when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end,
               w.reported_at desc
      limit $${params.length}`,
    params,
  );
  res.json({ workOrders: rows.map(toOrder) });
});

const createBody = z.object({
  machineId: z.number().int().positive(),
  title: text.trimmed(3, 140),
  description: optionalText(2000),
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  stopsLine: z.boolean().default(false),
});

workOrdersRouter.post('/', async (req, res) => {
  const body = parse(createBody, req.body);
  const user = currentUser(req);
  const id = await tx(async (db) => {
    const machine = await one<{ is_active: boolean }>(
      'select is_active from machines where id = $1',
      [body.machineId],
      db,
    );
    if (!machine) throw notFound('Machine');
    if (!machine.is_active) {
      throw conflict('machine_inactive', 'This machine is retired and cannot receive work orders.');
    }
    let row: { id: number } | undefined;
    try {
      // A savepoint keeps the transaction usable if the unique index rejects the row.
      await db.query('savepoint new_order');
      row = await one<{ id: number }>(
        `insert into work_orders (machine_id, title, description, priority, stops_line, reported_by)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [body.machineId, body.title, body.description, body.priority, body.stopsLine, user.id],
        db,
      );
    } catch (err) {
      if ((err as pg.DatabaseError).constraint === 'work_orders_one_active_stop_per_machine') {
        await db.query('rollback to savepoint new_order');
        const existing = await one<{ id: number }>(
          `select id from work_orders
            where machine_id = $1 and stops_line and status <> 'done'`,
          [body.machineId],
          db,
        );
        throw conflict(
          'machine_already_down',
          'This machine already has an open stoppage. Add your note to that work order instead.',
          { workOrderId: existing?.id },
        );
      }
      throw err;
    }
    await addEvent(db, row!.id, user.id, 'reported');
    return row!.id;
  });
  res.status(201).json(await loadDetail(id));
});

workOrdersRouter.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await loadDetail(id));
});

/** Take an open order for yourself. */
workOrdersRouter.post('/:id/claim', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const user = currentUser(req);
  await tx(async (db) => {
    const row = await one(
      `update work_orders
          set status = 'in_progress', assigned_to = $2, started_at = now()
        where id = $1 and status = 'open'
        returning id`,
      [id, user.id],
      db,
    );
    if (!row) {
      await ensureExists(db, id);
      throw conflict('not_open', 'Someone already picked up this work order.');
    }
    await addEvent(db, id, user.id, 'claimed');
  });
  res.json(await loadDetail(id));
});

/** Supervisor hands an unresolved order to a specific person. */
workOrdersRouter.post('/:id/assign', requireRole('supervisor'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { userId } = parse(z.object({ userId: z.number().int().positive() }), req.body);
  const user = currentUser(req);
  await tx(async (db) => {
    const assignee = await one<{ full_name: string }>(
      'select full_name from users where id = $1 and is_active',
      [userId],
      db,
    );
    if (!assignee) throw notFound('User');
    const row = await one(
      `update work_orders
          set assigned_to = $2,
              status = 'in_progress',
              started_at = coalesce(started_at, now())
        where id = $1 and status <> 'done'
        returning id`,
      [id, userId],
      db,
    );
    if (!row) {
      await ensureExists(db, id);
      throw conflict('already_done', 'This work order is already closed.');
    }
    await addEvent(db, id, user.id, 'assigned', null, {
      assigneeId: userId,
      assigneeName: assignee.full_name,
    });
  });
  res.json(await loadDetail(id));
});

workOrdersRouter.post('/:id/notes', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { note } = parse(z.object({ note: text.trimmed(1, 1000) }), req.body);
  const user = currentUser(req);
  await tx(async (db) => {
    await ensureExists(db, id);
    await addEvent(db, id, user.id, 'note', note);
  });
  res.status(201).json(await loadDetail(id));
});

const partBody = z.object({
  partId: z.number().int().positive(),
  qty: z.number().int().min(1).max(10_000),
});

/**
 * Use a spare part on a work order. One transaction: lock the order, take the
 * quantity off the shelf (only if enough is there), write the ledger row and
 * the timeline event. Either all of it happens or none of it.
 */
workOrdersRouter.post('/:id/parts', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(partBody, req.body);
  const user = currentUser(req);
  await tx(async (db) => {
    await lockForWork(db, id, user);
    // Atomic check-and-decrement: no row comes back unless the stock covers qty.
    const part = await one<{ sku: string; unit: string; stock_qty: number }>(
      `update parts
          set stock_qty = stock_qty - $2, updated_at = now()
        where id = $1 and stock_qty >= $2
        returning sku, unit, stock_qty`,
      [body.partId, body.qty],
      db,
    );
    if (!part) {
      const current = await one<{ stock_qty: number }>(
        'select stock_qty from parts where id = $1',
        [body.partId],
        db,
      );
      if (!current) throw notFound('Part');
      throw conflict('insufficient_stock', 'Not enough of this part in stock.', {
        available: current.stock_qty,
        requested: body.qty,
      });
    }
    await db.query(
      `insert into stock_movements (part_id, work_order_id, user_id, reason, delta, balance_after)
       values ($1, $2, $3, 'consume', $4, $5)`,
      [body.partId, id, user.id, -body.qty, part.stock_qty],
    );
    await addEvent(db, id, user.id, 'part_used', null, {
      partId: body.partId,
      sku: part.sku,
      unit: part.unit,
      qty: body.qty,
    });
  });
  res.status(201).json(await loadDetail(id));
});

const resolveBody = z.object({
  category: z.enum(CATEGORIES),
  rootCause: text.trimmed(3, 1000),
  resolution: text.trimmed(3, 1000),
});

workOrdersRouter.post('/:id/resolve', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(resolveBody, req.body);
  const user = currentUser(req);
  await tx(async (db) => {
    await lockForWork(db, id, user);
    await db.query(
      `update work_orders
          set status = 'done', resolved_at = now(), category = $2, root_cause = $3, resolution = $4
        where id = $1`,
      [id, body.category, body.rootCause, body.resolution],
    );
    await addEvent(db, id, user.id, 'resolved');
  });
  res.json(await loadDetail(id));
});

// ---------------------------------------------------------------------------

async function ensureExists(db: Db, id: number): Promise<void> {
  if (!(await one('select 1 from work_orders where id = $1', [id], db))) {
    throw notFound('Work order');
  }
}

/**
 * Lock the order row and check that `user` may work on it: it must be in
 * progress, and the user must be its assignee (or a supervisor).
 */
async function lockForWork(db: Db, id: number, user: AuthUser): Promise<void> {
  const order = await one<{ status: string; assigned_to: number | null }>(
    'select status, assigned_to from work_orders where id = $1 for update',
    [id],
    db,
  );
  if (!order) throw notFound('Work order');
  if (order.status !== 'in_progress') {
    throw conflict(
      'not_in_progress',
      order.status === 'open'
        ? 'Pick up this work order before working on it.'
        : 'This work order is already closed.',
    );
  }
  if (user.role !== 'supervisor' && order.assigned_to !== user.id) {
    throw forbidden('not_assignee', 'Only the assigned technician or a supervisor can do this.');
  }
}

async function addEvent(
  db: Db,
  workOrderId: number,
  userId: number,
  kind: string,
  note: string | null = null,
  meta: Record<string, unknown> = {},
): Promise<void> {
  await db.query(
    `insert into work_order_events (work_order_id, user_id, kind, note, meta)
     values ($1, $2, $3, $4, $5)`,
    [workOrderId, userId, kind, note, JSON.stringify(meta)],
  );
}

async function loadDetail(id: number) {
  const row = await one<OrderRow>(`${ORDER_SELECT} where w.id = $1`, [id]);
  if (!row) throw new HttpError(404, 'not_found', 'Work order not found.');
  const events = await query<{
    id: number;
    kind: string;
    note: string | null;
    meta: Record<string, unknown>;
    created_at: Date;
    user_name: string;
  }>(
    `select e.id, e.kind, e.note, e.meta, e.created_at, u.full_name as user_name
       from work_order_events e
       join users u on u.id = e.user_id
      where e.work_order_id = $1
      order by e.created_at, e.id`,
    [id],
  );
  const parts = await query<{
    part_id: number;
    sku: string;
    name_ar: string;
    name_en: string;
    unit: string;
    qty: number;
  }>(
    `select p.id as part_id, p.sku, p.name_ar, p.name_en, p.unit, sum(-sm.delta) as qty
       from stock_movements sm
       join parts p on p.id = sm.part_id
      where sm.work_order_id = $1
      group by p.id
      order by p.sku`,
    [id],
  );
  return {
    workOrder: toOrder(row),
    events: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      note: e.note,
      meta: e.meta,
      createdAt: e.created_at,
      userName: e.user_name,
    })),
    partsUsed: parts.map((p) => ({
      partId: p.part_id,
      sku: p.sku,
      nameAr: p.name_ar,
      nameEn: p.name_en,
      unit: p.unit,
      qty: p.qty,
    })),
  };
}
