-- Starknet Sepolia seat (Person 2) live-write quota. Used only by src/seats/starknet/quota.server.ts.
create table if not exists starknet_seat_quota (
  k text primary key,
  window_start timestamptz not null,
  writes integer not null default 0
);
