create table if not exists qpu_jobs (
  id text primary key,
  backend text not null,
  qasm text not null,
  status text not null,
  counts_json text,
  proves_hardware boolean not null default false,
  detail text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint qpu_jobs_not_hardware check (proves_hardware = false)
);
