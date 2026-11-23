-- Optional receipt for a nonce that already produced a Midnight transaction.
-- A replay reads this row. It does not submit again.
alter table midnight_write_nonce add column if not exists receipt text;
