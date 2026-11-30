import { Router } from 'express';
import { z } from 'zod';
import { currentUser } from '../auth/sessions.js';
import { config } from '../config.js';
import { one, query } from '../db.js';
import { conflict } from '../lib/errors.js';
import { parse, text } from '../lib/validate.js';

export const handoverRouter = Router();

export const SHIFTS = ['morning', 'afternoon', 'night'] as const;

const handoverQuery = z.object({
  date: z.iso.date().optional(),
  shift: z.enum(SHIFTS).optional(),
});

interface ShiftRef {
  shift_date: string;
  shift: (typeof SHIFTS)[number];
}

async function currentShift(): Promise<ShiftRef> {
  const row = await one<ShiftRef>(
    `select to_char(shift_date, 'YYYY-MM-DD') as shift_date, shift from shift_at($1)`,
    [config.plantTz],
  );
  return row!;
}

interface OrderRow {
  id: number;
  title: string;
  priority: string;
  status: string;
  stops_line: boolean;
  reported_at: Date;
  resolved_at: Date | null;
  machine_code: string;
  machine_name_ar: string;
  machine_name_en: string;
  assignee_name: string | null;
  category: string | null;
}
const toOrder = (r: OrderRow) => ({
  id: r.id,
  title: r.title,
  priority: r.priority,
  status: r.status,
  stopsLine: r.stops_line,
  reportedAt: r.reported_at,
  resolvedAt: r.resolved_at,
  category: r.category,
  machine: { code: r.machine_code, nameAr: r.machine_name_ar, nameEn: r.machine_name_en },
  assigneeName: r.assignee_name,
});
const ORDER_SELECT = `
  select w.id, w.title, w.priority, w.status, w.stops_line, w.reported_at, w.resolved_at,
         w.category, m.code as machine_code, m.name_ar as machine_name_ar,
         m.name_en as machine_name_en, au.full_name as assignee_name
    from work_orders w
    join machines m on m.id = w.machine_id
    left join users au on au.id = w.assigned_to`;
const PRIORITY_ORDER = `case w.priority when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end`;

/**
 * Everything the next crew needs from one shift, generated from the data
 * instead of a paper logbook: what broke, what was fixed, what is still open,
 * how long the line stood still, which parts left the shelf, and free notes.
 */
handoverRouter.get('/', async (req, res) => {
  const q = parse(handoverQuery, req.query);
  const now = await currentShift();
  const shiftDate = q.date ?? now.shift_date;
  const shift = q.shift ?? (q.date ? 'morning' : now.shift);
  const isCurrent = shiftDate === now.shift_date && shift === now.shift;

  const window = await one<{ w_from: Date; w_to: Date; started: boolean }>(
    `select lower(r) as w_from, upper(r) as w_to, lower(r) <= now() as started
       from shift_window($1::date, $2, $3) as r`,
    [shiftDate, shift, config.plantTz],
  );
  const { w_from: from, w_to: to } = window!;

  const reported = await query<OrderRow>(
    `${ORDER_SELECT} where w.reported_at >= $1 and w.reported_at < $2
      order by w.reported_at`,
    [from, to],
  );
  const resolved = await query<OrderRow>(
    `${ORDER_SELECT} where w.resolved_at >= $1 and w.resolved_at < $2
      order by w.resolved_at`,
    [from, to],
  );
  // Still unresolved when the shift ended (or right now, for the running shift).
  const carried = await query<OrderRow>(
    `${ORDER_SELECT}
      where w.reported_at < least($1::timestamptz, now())
        and (w.resolved_at is null or w.resolved_at >= least($1::timestamptz, now()))
      order by ${PRIORITY_ORDER}, w.reported_at`,
    [to],
  );
  const downtime = await one<{ minutes: number }>(
    `select coalesce(round(sum(
              overlap_minutes(reported_at, coalesce(resolved_at, now()), $1, least($2::timestamptz, now()))
            )), 0) as minutes
       from work_orders
      where stops_line and reported_at < $2 and coalesce(resolved_at, now()) > $1`,
    [from, to],
  );
  const parts = await query<{
    sku: string;
    name_ar: string;
    name_en: string;
    unit: string;
    qty: number;
    stock_qty: number;
    min_qty: number;
  }>(
    `select p.sku, p.name_ar, p.name_en, p.unit, sum(-sm.delta) as qty, p.stock_qty, p.min_qty
       from stock_movements sm
       join parts p on p.id = sm.part_id
      where sm.reason = 'consume' and sm.created_at >= $1 and sm.created_at < $2
      group by p.id
      order by p.sku`,
    [from, to],
  );
  const notes = await query<{ id: number; note: string; created_at: Date; user_name: string }>(
    `select n.id, n.note, n.created_at, u.full_name as user_name
       from handover_notes n
       join users u on u.id = n.user_id
      where n.shift_date = $1::date and n.shift = $2
      order by n.created_at`,
    [shiftDate, shift],
  );

  res.json({
    shiftDate,
    shift,
    isCurrent,
    hasStarted: window!.started,
    window: { from, to, timeZone: config.plantTz },
    summary: {
      downtimeMinutes: downtime!.minutes,
      reported: reported.length,
      resolved: resolved.length,
      carriedOver: carried.length,
    },
    reported: reported.map(toOrder),
    resolved: resolved.map(toOrder),
    carriedOver: carried.map(toOrder),
    partsUsed: parts.map((p) => ({
      sku: p.sku,
      nameAr: p.name_ar,
      nameEn: p.name_en,
      unit: p.unit,
      qty: p.qty,
      isLow: p.stock_qty <= p.min_qty,
    })),
    notes: notes.map((n) => ({
      id: n.id,
      note: n.note,
      createdAt: n.created_at,
      userName: n.user_name,
    })),
  });
});

const noteBody = z.object({
  note: text.trimmed(3, 1000),
  date: z.iso.date(),
  shift: z.enum(SHIFTS),
});

/** Notes can only be added to the shift that is running now. */
handoverRouter.post('/notes', async (req, res) => {
  const body = parse(noteBody, req.body);
  const user = currentUser(req);
  const now = await currentShift();
  if (body.date !== now.shift_date || body.shift !== now.shift) {
    throw conflict('shift_closed', 'That shift is over. Notes go on the current shift.');
  }
  const row = await one<{ id: number }>(
    `insert into handover_notes (shift_date, shift, user_id, note)
     values ($1::date, $2, $3, $4) returning id`,
    [body.date, body.shift, user.id, body.note],
  );
  res.status(201).json({ id: row!.id });
});
