create table if not exists action_guard_archive (
  id text not null,
  desk_id text not null,
  repository text not null,
  decision text not null,
  head_commit text not null,
  record_json text not null,
  created_at timestamptz not null default now(),
  primary key (desk_id, id, head_commit)
);

create index if not exists action_guard_archive_desk
  on action_guard_archive (desk_id, created_at desc);
