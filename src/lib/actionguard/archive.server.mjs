// @ts-nocheck
/**
 * Lookup index for the Action Guard archive.
 * Hedera is the ordered log. This table exists only when a database is configured.
 */
const CREATE_TABLE = `create table if not exists action_guard_archive (
  id text not null,
  desk_id text not null,
  repository text not null,
  decision text not null,
  head_commit text not null,
  record_json text not null,
  created_at timestamptz not null default now(),
  primary key (desk_id, id, head_commit)
)`;
const CREATE_INDEX = `create index if not exists action_guard_archive_desk
  on action_guard_archive (desk_id, created_at desc)`;

const ready = new Set();

async function sqlOrNull() {
  try {
    const { getSql } = await import("../db.ts");
    return await getSql();
  } catch {
    return null;
  }
}

async function ensure(sql) {
  if (ready.has(sql)) return;
  await sql.query(CREATE_TABLE);
  await sql.query(CREATE_INDEX);
  ready.add(sql);
}

/** @param {any} record */
export async function saveArchiveRecord(record) {
  const sql = await sqlOrNull();
  if (!sql) return { stored: false, where: "hedera-topic-only", detail: "No database is configured. The Hedera topic is the durable log." };
  try {
    await ensure(sql);
    await sql.query(
      `insert into action_guard_archive (id, desk_id, repository, decision, head_commit, record_json)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (desk_id, id, head_commit) do nothing`,
      [record.id, record.deskId, record.subject.repository, record.subject.decision, record.subject.headCommit, JSON.stringify(record)],
    );
    return { stored: true, where: "database", detail: "Stored for this account. A database restart keeps it when DATABASE_URL is set." };
  } catch (error) {
    return { stored: false, where: "hedera-topic-only", detail: error instanceof Error ? error.message : "database write failed" };
  }
}

/** @param {string} deskId @param {number} limit */
export async function listArchiveRecords(deskId, limit = 50) {
  const sql = await sqlOrNull();
  if (!sql) return [];
  try {
    await ensure(sql);
    const rows = await sql.query(
      `select record_json from action_guard_archive where desk_id = $1 order by created_at desc limit $2`,
      [deskId, Math.min(100, Math.max(1, limit))],
    );
    return rows.map((row) => JSON.parse(row.record_json));
  } catch {
    return [];
  }
}
