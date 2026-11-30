-- Shift handover: notes left for the next crew, plus the SQL helpers that turn
-- "the afternoon shift of 30 Nov" into an exact time window in the plant's
-- time zone and measure how much of a stoppage falls inside a window.

create table handover_notes (
  id         bigint generated always as identity primary key,
  shift_date date        not null,
  shift      text        not null check (shift in ('morning', 'afternoon', 'night')),
  user_id    bigint      not null references users (id) on delete restrict,
  note       text        not null check (char_length(note) between 3 and 1000),
  created_at timestamptz not null default now()
);
create index handover_notes_shift_idx on handover_notes (shift_date, shift, created_at);
create index handover_notes_user_id_idx on handover_notes (user_id);

-- Shifts: morning 06:00–14:00, afternoon 14:00–22:00, night 22:00–06:00 (next
-- day), all in local plant time. Both ends are computed from local wall-clock
-- times, so the window stays correct across daylight-saving changes.
create function shift_window(p_date date, p_shift text, p_tz text)
returns tstzrange
language sql
stable
return case p_shift
  when 'morning' then tstzrange(
    (p_date + time '06:00') at time zone p_tz,
    (p_date + time '14:00') at time zone p_tz, '[)')
  when 'afternoon' then tstzrange(
    (p_date + time '14:00') at time zone p_tz,
    (p_date + time '22:00') at time zone p_tz, '[)')
  when 'night' then tstzrange(
    (p_date + time '22:00') at time zone p_tz,
    ((p_date + 1) + time '06:00') at time zone p_tz, '[)')
end;

-- The shift that contains p_now. The night shift belongs to the date it
-- started on, so 02:00 on 1 Dec is still "night of 30 Nov".
create function shift_at(p_tz text, p_now timestamptz default now())
returns table (shift_date date, shift text)
language sql
stable
as $$
  with l as (select p_now at time zone p_tz as ts)
  select
    case when ts::time < time '06:00' then (ts::date - 1) else ts::date end,
    case
      when ts::time >= time '06:00' and ts::time < time '14:00' then 'morning'
      when ts::time >= time '14:00' and ts::time < time '22:00' then 'afternoon'
      else 'night'
    end
  from l
$$;

-- Minutes of the interval [p_start, p_end) that fall inside [p_from, p_to).
-- Used to clamp a stoppage to a shift or a reporting period.
create function overlap_minutes(
  p_start timestamptz, p_end timestamptz, p_from timestamptz, p_to timestamptz)
returns numeric
language sql
immutable
return greatest(
  0,
  extract(epoch from (least(p_end, p_to) - greatest(p_start, p_from)))
) / 60.0;
