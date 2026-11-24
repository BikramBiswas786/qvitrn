-- Separate product. Public index of data-NFT mints. Ciphertext is not stored here.
create table if not exists midnight_data_nft (
  object_id text primary key,
  owner text not null,
  title text not null default '',
  kind text not null default 'NFT',
  supply integer not null default 1,
  bytes integer not null,
  commitment text not null,
  pq_alg text not null,
  manifest_tx text,
  manifest_url text,
  manifest_address text,
  cells text not null default '[]',
  created_at timestamptz not null default now()
);
