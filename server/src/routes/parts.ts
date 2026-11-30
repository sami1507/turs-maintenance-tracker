import { Router } from 'express';
import { z } from 'zod';
import { currentUser, requireRole } from '../auth/sessions.js';
import { one, query, tx } from '../db.js';
import { conflict, notFound } from '../lib/errors.js';
import { idParam, optionalText, parse, text } from '../lib/validate.js';

export const partsRouter = Router();

interface PartRow {
  id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit: string;
  stock_qty: number;
  min_qty: number;
  location: string | null;
  updated_at: Date;
}
const toPart = (p: PartRow) => ({
  id: p.id,
  sku: p.sku,
  nameAr: p.name_ar,
  nameEn: p.name_en,
  unit: p.unit,
  stockQty: p.stock_qty,
  minQty: p.min_qty,
  location: p.location,
  isLow: p.stock_qty <= p.min_qty,
  updatedAt: p.updated_at,
});
const PART_COLUMNS = 'id, sku, name_ar, name_en, unit, stock_qty, min_qty, location, updated_at';

const listQuery = z.object({
  q: z.string().trim().max(80).optional(),
  low: z.enum(['true', 'false']).optional(),
});

partsRouter.get('/', async (req, res) => {
  const filters = parse(listQuery, req.query);
  const where: string[] = [];
  const params: unknown[] = [];
  if (filters.low === 'true') where.push('stock_qty <= min_qty');
  if (filters.q) {
    params.push(`%${filters.q.replace(/[\\%_]/g, '\\$&')}%`);
    where.push('(sku ilike $1 or name_ar ilike $1 or name_en ilike $1 or location ilike $1)');
  }
  const rows = await query<PartRow>(
    `select ${PART_COLUMNS} from parts
      ${where.length ? `where ${where.join(' and ')}` : ''}
      order by (stock_qty <= min_qty) desc, sku`,
    params,
  );
  res.json({ parts: rows.map(toPart) });
});

const createBody = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{3,24}$/, 'Use 3–24 letters, digits or dashes.'),
  nameAr: text.trimmed(2, 80),
  nameEn: text.trimmed(2, 80),
  unit: z.enum(['pcs', 'm', 'set', 'l', 'kg']).default('pcs'),
  minQty: z.number().int().min(0).max(100_000).default(0),
  initialQty: z.number().int().min(0).max(100_000).default(0),
  location: optionalText(40),
});

partsRouter.post('/', requireRole('supervisor'), async (req, res) => {
  const body = parse(createBody, req.body);
  const user = currentUser(req);
  const part = await tx(async (db) => {
    const row = await one<PartRow>(
      `insert into parts (sku, name_ar, name_en, unit, stock_qty, min_qty, location)
       values ($1, $2, $3, $4, $5, $6, $7)
       returning ${PART_COLUMNS}`,
      [body.sku, body.nameAr, body.nameEn, body.unit, body.initialQty, body.minQty, body.location],
      db,
    );
    if (body.initialQty > 0) {
      await db.query(
        `insert into stock_movements (part_id, user_id, reason, delta, balance_after)
         values ($1, $2, 'initial', $3, $3)`,
        [row!.id, user.id, body.initialQty],
      );
    }
    return row!;
  });
  res.status(201).json({ part: toPart(part) });
});

const stockBody = z.object({
  reason: z.enum(['restock', 'adjust']),
  delta: z
    .number()
    .int()
    .min(-100_000)
    .max(100_000)
    .refine((n) => n !== 0, 'Quantity cannot be zero.'),
  note: optionalText(300),
});

/** Supervisor receives stock (+) or corrects a count (±). */
partsRouter.post('/:id/stock', requireRole('supervisor'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(stockBody, req.body);
  if (body.reason === 'restock' && body.delta < 0) {
    throw conflict('invalid_restock', 'A restock must add stock. Use an adjustment to remove it.');
  }
  const user = currentUser(req);
  const part = await tx(async (db) => {
    const row = await one<PartRow>(
      `update parts
          set stock_qty = stock_qty + $2, updated_at = now()
        where id = $1 and stock_qty + $2 >= 0
        returning ${PART_COLUMNS}`,
      [id, body.delta],
      db,
    );
    if (!row) {
      const current = await one<{ stock_qty: number }>('select stock_qty from parts where id = $1', [id], db);
      if (!current) throw notFound('Part');
      throw conflict('insufficient_stock', 'Stock cannot go below zero.', {
        available: current.stock_qty,
        requested: -body.delta,
      });
    }
    await db.query(
      `insert into stock_movements (part_id, user_id, reason, delta, balance_after, note)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, user.id, body.reason, body.delta, row.stock_qty, body.note],
    );
    return row;
  });
  res.json({ part: toPart(part) });
});

partsRouter.get('/:id/movements', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const part = await one<PartRow>(`select ${PART_COLUMNS} from parts where id = $1`, [id]);
  if (!part) throw notFound('Part');
  const rows = await query<{
    id: number;
    reason: string;
    delta: number;
    balance_after: number;
    note: string | null;
    created_at: Date;
    user_name: string;
    work_order_id: number | null;
    work_order_title: string | null;
  }>(
    `select sm.id, sm.reason, sm.delta, sm.balance_after, sm.note, sm.created_at,
            u.full_name as user_name, w.id as work_order_id, w.title as work_order_title
       from stock_movements sm
       join users u on u.id = sm.user_id
       left join work_orders w on w.id = sm.work_order_id
      where sm.part_id = $1
      order by sm.created_at desc, sm.id desc
      limit 50`,
    [id],
  );
  res.json({
    part: toPart(part),
    movements: rows.map((m) => ({
      id: m.id,
      reason: m.reason,
      delta: m.delta,
      balanceAfter: m.balance_after,
      note: m.note,
      createdAt: m.created_at,
      userName: m.user_name,
      workOrder: m.work_order_id ? { id: m.work_order_id, title: m.work_order_title } : null,
    })),
  });
});
