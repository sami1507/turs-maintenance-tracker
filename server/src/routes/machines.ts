import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth/sessions.js';
import { one, query } from '../db.js';
import { conflict, notFound } from '../lib/errors.js';
import { idParam, parse, text } from '../lib/validate.js';

export const machinesRouter = Router();

interface FloorRow {
  id: number;
  line_id: number;
  code: string;
  name_ar: string;
  name_en: string;
  criticality: string;
  is_active: boolean;
  open_orders: number;
  stop_id: number | null;
  stop_title: string | null;
  stop_since: Date | null;
  stop_priority: string | null;
  stop_status: string | null;
  stop_assignee: string | null;
}

/** The shop floor: every line with its machines and what is wrong with them right now. */
machinesRouter.get('/floor', async (req, res) => {
  const includeInactive = req.query.all === 'true' && req.user?.role === 'supervisor';
  const lines = await query<{ id: number; code: string; name_ar: string; name_en: string }>(
    'select id, code, name_ar, name_en from lines order by sort_order, code',
  );
  const machines = await query<FloorRow>(
    `select m.id, m.line_id, m.code, m.name_ar, m.name_en, m.criticality, m.is_active,
            (select count(*) from work_orders o
              where o.machine_id = m.id and o.status <> 'done') as open_orders,
            s.id as stop_id, s.title as stop_title, s.reported_at as stop_since,
            s.priority as stop_priority, s.status as stop_status, su.full_name as stop_assignee
       from machines m
       left join work_orders s
              on s.machine_id = m.id and s.stops_line and s.status <> 'done'
       left join users su on su.id = s.assigned_to
      where m.is_active or $1
      order by m.code`,
    [includeInactive],
  );
  res.json({
    lines: lines.map((l) => ({
      id: l.id,
      code: l.code,
      nameAr: l.name_ar,
      nameEn: l.name_en,
      machines: machines
        .filter((m) => m.line_id === l.id)
        .map((m) => ({
          id: m.id,
          code: m.code,
          nameAr: m.name_ar,
          nameEn: m.name_en,
          criticality: m.criticality,
          isActive: m.is_active,
          openOrders: m.open_orders,
          activeStop: m.stop_id
            ? {
                workOrderId: m.stop_id,
                title: m.stop_title,
                since: m.stop_since,
                priority: m.stop_priority,
                status: m.stop_status,
                assigneeName: m.stop_assignee,
              }
            : null,
        })),
    })),
  });
});

const machineBody = z.object({
  lineId: z.number().int().positive(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,16}$/, 'Use 2–16 letters, digits or dashes.'),
  nameAr: text.trimmed(2, 80),
  nameEn: text.trimmed(2, 80),
  criticality: z.enum(['low', 'medium', 'high']).default('medium'),
});

machinesRouter.post('/machines', requireRole('supervisor'), async (req, res) => {
  const body = parse(machineBody, req.body);
  const line = await one('select 1 from lines where id = $1', [body.lineId]);
  if (!line) throw notFound('Line');
  const row = await one<{ id: number }>(
    `insert into machines (line_id, code, name_ar, name_en, criticality)
     values ($1, $2, $3, $4, $5) returning id`,
    [body.lineId, body.code, body.nameAr, body.nameEn, body.criticality],
  );
  res.status(201).json({ id: row!.id });
});

const machinePatch = z
  .object({
    nameAr: text.trimmed(2, 80),
    nameEn: text.trimmed(2, 80),
    criticality: z.enum(['low', 'medium', 'high']),
    isActive: z.boolean(),
  })
  .partial();

machinesRouter.patch('/machines/:id', requireRole('supervisor'), async (req, res) => {
  const { id } = parse(idParam, req.params);
  const body = parse(machinePatch, req.body);
  if (body.isActive === false) {
    const busy = await one(`select 1 from work_orders where machine_id = $1 and status <> 'done' limit 1`, [
      id,
    ]);
    if (busy) {
      throw conflict(
        'machine_has_open_orders',
        'Close the open work orders on this machine before retiring it.',
      );
    }
  }
  const row = await one<{ id: number }>(
    `update machines
        set name_ar = coalesce($2, name_ar),
            name_en = coalesce($3, name_en),
            criticality = coalesce($4, criticality),
            is_active = coalesce($5, is_active)
      where id = $1
      returning id`,
    [id, body.nameAr ?? null, body.nameEn ?? null, body.criticality ?? null, body.isActive ?? null],
  );
  if (!row) throw notFound('Machine');
  res.json({ id: row.id });
});

/** Active people, for the "assign to" picker. */
machinesRouter.get('/users', async (_req, res) => {
  const rows = await query<{ id: number; full_name: string; role: string }>(
    'select id, full_name, role from users where is_active order by full_name',
  );
  res.json({ users: rows.map((u) => ({ id: u.id, fullName: u.full_name, role: u.role })) });
});
