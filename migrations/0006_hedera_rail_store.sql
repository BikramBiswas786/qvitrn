-- Hedera seat (Person 3) live-write quota and replay guard.
-- Separate from action_guard_rail_quota so Hedera limits never affect other seats.
create table if not exists hedera_rail_quota (
  k text primary key,
  window_start timestamptz not null,
  writes integer not null default 0,
  units integer not null default 0
);

create table if not exists hedera_rail_replay (
  k text primary key,
  expires_at timestamptz not null
);
