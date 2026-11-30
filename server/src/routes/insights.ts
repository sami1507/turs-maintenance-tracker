import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { one, query } from '../db.js';
import { parse } from '../lib/validate.js';

export const insightsRouter = Router();

const rangeQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

/**
 * Downtime analysis for the last N local days (today included). Stoppages are
 * clamped to the period with overlap_minutes(), so a fault that began before
 * the period, or is still running, only contributes the minutes inside it.
 */
insightsRouter.get('/', async (req, res) => {
  const { days } = parse(rangeQuery, req.query);
  const tz = config.plantTz;

  // $1 = tz, $2 = days. Period: local midnight (days-1) days ago → now.
  const period = `
    period as (
      select (date_trunc('day', now() at time zone $1) - make_interval(days => $2 - 1))
               at time zone $1 as p_from,
             now() as p_to
    ),
    stops as (
      select w.id, w.machine_id, w.category, w.reported_at, w.resolved_at,
             overlap_minutes(w.reported_at, coalesce(w.resolved_at, now()), p.p_from, p.p_to) as minutes
        from work_orders w, period p
       where w.stops_line
         and w.reported_at < p.p_to
         and coalesce(w.resolved_at, now()) > p.p_from
    )`;

  const kpis = await one<{
    p_from: Date;
    p_to: Date;
    downtime_minutes: number;
    stops: number;
    mttr_minutes: number | null;
    open_orders: number;
    machines_down: number;
    low_stock: number;
  }>(
    `with ${period}
     select p.p_from, p.p_to,
            coalesce((select round(sum(minutes)) from stops), 0) as downtime_minutes,
            (select count(*) from stops) as stops,
            (select round(avg(extract(epoch from (resolved_at - reported_at)) / 60))
               from stops where resolved_at is not null) as mttr_minutes,
            (select count(*) from work_orders where status <> 'done') as open_orders,
            (select count(*) from work_orders where stops_line and status <> 'done') as machines_down,
            (select count(*) from parts where stock_qty <= min_qty) as low_stock
       from period p`,
    [tz, days],
  );

  const byMachine = await query<{
    machine_id: number;
    code: string;
    name_ar: string;
    name_en: string;
    minutes: number;
    stops: number;
    cumulative_pct: number;
  }>(
    `with ${period},
     per_machine as (
       select machine_id, sum(minutes) as minutes, count(*) as stops
         from stops group by machine_id
     )
     select m.id as machine_id, m.code, m.name_ar, m.name_en,
            round(pm.minutes) as minutes, pm.stops,
            round(100 * sum(pm.minutes) over (order by pm.minutes desc, m.code)
                      / nullif(sum(pm.minutes) over (), 0), 1) as cumulative_pct
       from per_machine pm
       join machines m on m.id = pm.machine_id
      where pm.minutes > 0
      order by pm.minutes desc, m.code`,
    [tz, days],
  );

  const byCategory = await query<{ category: string; minutes: number; stops: number }>(
    `with ${period}
     select coalesce(category, 'unresolved') as category,
            round(sum(minutes)) as minutes, count(*) as stops
       from stops
      group by 1
      order by sum(minutes) desc`,
    [tz, days],
  );

  const daily = await query<{ day: string; minutes: number }>(
    `with ${period},
     days as (
       select d::date as day,
              d at time zone $1 as d_from,
              (d + interval '1 day') at time zone $1 as d_to
         from generate_series(
                date_trunc('day', now() at time zone $1) - make_interval(days => $2 - 1),
                date_trunc('day', now() at time zone $1),
                interval '1 day') as d
     )
     select to_char(days.day, 'YYYY-MM-DD') as day,
            -- "filter" matters: on days without stoppages the left join yields a
            -- NULL row, and greatest()/least() would silently ignore the NULLs.
            coalesce(round(sum(overlap_minutes(
              s.reported_at, coalesce(s.resolved_at, now()), days.d_from, least(days.d_to, now())
            )) filter (where s.id is not null)), 0) as minutes
       from days
       left join stops s
              on s.reported_at < days.d_to and coalesce(s.resolved_at, now()) > days.d_from
      group by days.day
      order by days.day`,
    [tz, days],
  );

  res.json({
    range: { days, from: kpis!.p_from, to: kpis!.p_to, timeZone: tz },
    kpis: {
      downtimeMinutes: kpis!.downtime_minutes,
      stops: kpis!.stops,
      mttrMinutes: kpis!.mttr_minutes,
      openOrders: kpis!.open_orders,
      machinesDown: kpis!.machines_down,
      lowStockParts: kpis!.low_stock,
    },
    byMachine: byMachine.map((r) => ({
      machineId: r.machine_id,
      code: r.code,
      nameAr: r.name_ar,
      nameEn: r.name_en,
      minutes: r.minutes,
      stops: r.stops,
      cumulativePct: r.cumulative_pct,
    })),
    byCategory,
    daily,
  });
});
