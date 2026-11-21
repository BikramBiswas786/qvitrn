-- Midnight desk only. Atomic live-write quota and single-use write nonces.
create table if not exists midnight_write_quota (
  k text primary key,
  window_start timestamptz not null,
  writes integer not null default 0
);

create table if not exists midnight_write_nonce (
  nonce text primary key,
  used_at timestamptz not null default now()
);
