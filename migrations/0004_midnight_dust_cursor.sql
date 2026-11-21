create table if not exists midnight_dust_cursor (
  id text primary key,
  cursor text not null,
  applied integer not null default 0,
  updated_at timestamptz not null default now()
);
