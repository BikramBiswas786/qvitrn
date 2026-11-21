create table if not exists action_guard_rail_quota (
  k text primary key,
  window_start timestamptz not null,
  writes integer not null default 0,
  units integer not null default 0
);
