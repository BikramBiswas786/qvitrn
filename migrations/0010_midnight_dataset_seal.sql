-- Opening keys for dataset NFTs. The escrow secret is server-only.
-- The public market index must not select escrow_sk or the ciphertext columns.
create table if not exists midnight_dataset_escrow (
  id text primary key,
  public_key text not null,
  escrow_sk text not null
);

create table if not exists midnight_dataset_seal (
  object_id text primary key,
  issuer text not null,
  possessor text not null,
  price_tnight integer,
  generation integer not null default 1,
  kem_ciphertext text not null,
  aes_nonce text not null,
  aes_ciphertext text not null,
  plaintext_sha384 text not null,
  possessor_dsa_pk text,
  updated_at timestamptz not null default now()
);
