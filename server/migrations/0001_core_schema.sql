-- Turs core schema: people, plant layout, work orders and the spare-parts ledger.
-- Conventions: bigint identity keys, timestamptz everywhere, text + CHECK for
-- small closed vocabularies, and an index on every foreign key.

create table users (
  id            bigint generated always as identity primary key,
  email         text        not null,
  full_name     text        not null check (char_length(full_name) between 2 and 80),
  role          text        not null check (role in ('technician', 'supervisor')),
  password_hash text        not null,
  is_active     boolean     not null default true,
  created_at    timestamptz not null default now()
);
create unique index users_email_lower_key on users (lower(email));

-- Opaque session tokens; only a SHA-256 digest of the token is stored.
create table sessions (
  id         bigint generated always as identity primary key,
  user_id    bigint      not null references users (id) on delete cascade,
  token_hash text        not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user_id_idx on sessions (user_id);
create index sessions_expires_at_idx on sessions (expires_at);

create table lines (
  id         bigint generated always as identity primary key,
  code       text    not null unique check (code ~ '^[A-Z0-9-]{1,12}$'),
  name_ar    text    not null check (char_length(name_ar) between 2 and 80),
  name_en    text    not null check (char_length(name_en) between 2 and 80),
  sort_order integer not null default 0
);

create table machines (
  id          bigint generated always as identity primary key,
  line_id     bigint      not null references lines (id) on delete restrict,
  code        text        not null unique check (code ~ '^[A-Z0-9-]{2,16}$'),
  name_ar     text        not null check (char_length(name_ar) between 2 and 80),
  name_en     text        not null check (char_length(name_en) between 2 and 80),
  criticality text        not null default 'medium'
                          check (criticality in ('low', 'medium', 'high')),
  is_active   boolean     not null default true,
  created_at  timestamptz not null default now()
);
create index machines_line_id_idx on machines (line_id);

create table work_orders (
  id          bigint generated always as identity primary key,
  machine_id  bigint      not null references machines (id) on delete restrict,
  title       text        not null check (char_length(title) between 3 and 140),
  description text        check (description is null or char_length(description) <= 2000),
  priority    text        not null default 'medium'
                          check (priority in ('low', 'medium', 'high', 'critical')),
  status      text        not null default 'open'
                          check (status in ('open', 'in_progress', 'done')),
  -- true when the fault stops the machine: its duration counts as downtime.
  stops_line  boolean     not null default false,
  category    text        check (category in ('mechanical', 'electrical', 'pneumatic', 'sensor',
                                              'control', 'material', 'operator', 'other')),
  root_cause  text        check (root_cause is null or char_length(root_cause) <= 1000),
  resolution  text        check (resolution is null or char_length(resolution) <= 1000),
  reported_by bigint      not null references users (id) on delete restrict,
  assigned_to bigint      references users (id) on delete restrict,
  reported_at timestamptz not null default now(),
  started_at  timestamptz,
  resolved_at timestamptz,
  constraint work_orders_started_after_reported
    check (started_at is null or started_at >= reported_at),
  constraint work_orders_resolved_after_reported
    check (resolved_at is null or resolved_at >= reported_at),
  -- "done" and a resolution timestamp always travel together.
  constraint work_orders_done_iff_resolved
    check ((status = 'done') = (resolved_at is not null)),
  constraint work_orders_done_has_category
    check (status <> 'done' or category is not null),
  constraint work_orders_active_has_assignee
    check (status = 'open' or assigned_to is not null)
);

-- A machine cannot be "down" twice at once: at most one unresolved
-- line-stopping order per machine. This is what keeps downtime from being
-- double-counted when two people report the same stoppage.
create unique index work_orders_one_active_stop_per_machine
  on work_orders (machine_id)
  where stops_line and status <> 'done';

create index work_orders_machine_id_idx on work_orders (machine_id);
create index work_orders_status_reported_idx on work_orders (status, reported_at desc);
create index work_orders_reported_by_idx on work_orders (reported_by);
create index work_orders_assigned_to_idx on work_orders (assigned_to) where assigned_to is not null;
-- Downtime reports scan stoppages by their time window.
create index work_orders_stop_window_idx on work_orders (reported_at, resolved_at) where stops_line;

create table work_order_events (
  id            bigint generated always as identity primary key,
  work_order_id bigint      not null references work_orders (id) on delete cascade,
  user_id       bigint      not null references users (id) on delete restrict,
  kind          text        not null
                            check (kind in ('reported', 'claimed', 'assigned', 'note',
                                            'part_used', 'resolved')),
  note          text        check (note is null or char_length(note) between 1 and 1000),
  meta          jsonb       not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  constraint work_order_events_note_has_text check (kind <> 'note' or note is not null)
);
create index work_order_events_order_idx on work_order_events (work_order_id, created_at);
create index work_order_events_user_id_idx on work_order_events (user_id);

create table parts (
  id         bigint generated always as identity primary key,
  sku        text        not null unique check (sku ~ '^[A-Z0-9-]{3,24}$'),
  name_ar    text        not null check (char_length(name_ar) between 2 and 80),
  name_en    text        not null check (char_length(name_en) between 2 and 80),
  unit       text        not null default 'pcs' check (unit in ('pcs', 'm', 'set', 'l', 'kg')),
  stock_qty  integer     not null default 0,
  min_qty    integer     not null default 0,
  location   text        check (location is null or char_length(location) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Last line of defence: the shelf can never hold a negative quantity,
  -- whatever the application code does.
  constraint parts_stock_not_negative check (stock_qty >= 0),
  constraint parts_min_not_negative check (min_qty >= 0)
);

-- Append-only ledger: every change to parts.stock_qty has a row here.
create table stock_movements (
  id            bigint generated always as identity primary key,
  part_id       bigint      not null references parts (id) on delete restrict,
  work_order_id bigint      references work_orders (id) on delete restrict,
  user_id       bigint      not null references users (id) on delete restrict,
  reason        text        not null check (reason in ('initial', 'restock', 'adjust', 'consume')),
  delta         integer     not null check (delta <> 0),
  balance_after integer     not null check (balance_after >= 0),
  note          text        check (note is null or char_length(note) <= 300),
  created_at    timestamptz not null default now(),
  -- Consumption is always tied to the work order it was used on.
  constraint stock_movements_consume_links_order
    check ((reason = 'consume') = (work_order_id is not null)),
  constraint stock_movements_consume_is_negative check (reason <> 'consume' or delta < 0),
  constraint stock_movements_incoming_is_positive
    check (reason not in ('initial', 'restock') or delta > 0)
);
create index stock_movements_part_idx on stock_movements (part_id, created_at desc);
create index stock_movements_work_order_idx on stock_movements (work_order_id)
  where work_order_id is not null;
create index stock_movements_user_id_idx on stock_movements (user_id);
-- The shift handover lists parts consumed inside a time window.
create index stock_movements_consumed_at_idx on stock_movements (created_at) where reason = 'consume';
