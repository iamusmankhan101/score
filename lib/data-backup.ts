import { db } from "@/lib/db";
import { encryptValue, encryptionEnabled } from "@/lib/data-crypto";
import { invalidatePublicSalon } from "@/lib/public-salon-cache";

export type BackupReason =
  | "before-write"
  | "manual-snapshot"
  | "scheduled-snapshot"
  | "before-account-delete";

export interface SalonDataBackupRow {
  id: string;
  userId: string;
  entity: string;
  locationId: string;
  dataKind: string;
  data: string;
  recordCount: number;
  reason: BackupReason;
  sourceUpdatedAt: string | null;
  createdAt: string;
}

export interface DatabaseBackupArchive {
  id: string;
  reason: BackupReason;
  tableCount: number;
  totalRows: number;
  createdAt: string;
}

function backupId(): string {
  return `backup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function recordCountFor(data: string): number {
  // 0 rather than null for non-list data (e.g. settings, a single object) —
  // the live salon_data_backups table has record_count as NOT NULL, and
  // CREATE TABLE IF NOT EXISTS can't loosen that constraint on a table that
  // already exists, so passing null here fails the write outright.
  try {
    const parsed = JSON.parse(data) as unknown;
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export function dataKindFromEntity(entity: string): string {
  const parts = entity.split("_");
  const last = parts.at(-1) || entity;
  if (entity.endsWith("_salon_invoices")) return "salon_invoices";
  if (entity.endsWith("_loyalty_history")) return "loyalty_history";
  if (entity.endsWith("_held_sales")) return "held_sales";
  return last;
}

export function locationIdFromEntity(entity: string, userId: string): string {
  const suffix = entity === userId ? "" : entity.startsWith(`${userId}_`) ? entity.slice(userId.length + 1) : "";
  if (!suffix) return "main";
  const dataKind = dataKindFromEntity(entity);
  const bareKinds = new Set(["settings", "loyalty_history", "clients", "appointments", "staff", "services", "inventory", "expenses", "salon_invoices", "held_sales"]);
  if (bareKinds.has(suffix)) return "main";
  if (!suffix.endsWith(`_${dataKind}`)) return "main";
  const location = suffix.slice(0, -(dataKind.length + 1));
  return location || "main";
}

/**
 * A restored entity must also be removed from the active deletion tombstones.
 * Otherwise GET /api/db filters the freshly restored rows out again before a
 * browser can see them.
 */
type RestoredIds = Map<string, Set<string>>;

function idsFromBackupData(data: string): Set<string> {
  try {
    const parsed = JSON.parse(data) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter((item): item is { id?: unknown } => !!item && typeof item === "object")
        .map((item) => String(item.id ?? ""))
        .filter(Boolean),
    );
  } catch {
    return new Set();
  }
}

async function reviveRestoredKinds(userId: string, locationId: string, restored: RestoredIds): Promise<void> {
  if (restored.size === 0) return;
  const key = salonDataKey(userId, locationId, "deleted_records");
  const result = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [key] });
  if (result.rows.length === 0) return;
  let tombstones: Array<{ entity?: unknown; restoredAt?: unknown; [key: string]: unknown }>;
  try {
    const parsed = JSON.parse(result.rows[0].data as string) as unknown;
    if (!Array.isArray(parsed)) return;
    tombstones = parsed as Array<{ entity?: unknown; restoredAt?: unknown; [key: string]: unknown }>;
  } catch {
    return;
  }
  const next = tombstones.map((tombstone) => {
    const ids = typeof tombstone.entity === "string" ? restored.get(tombstone.entity) : undefined;
    if (!ids || !ids.has(String(tombstone.id ?? "")) || tombstone.restoredAt) return tombstone;
    const now = new Date().toISOString();
    return { ...tombstone, restoredAt: now, _updatedAt: now };
  });
  if (JSON.stringify(next) === JSON.stringify(tombstones)) return;
  await db.execute({
    sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)",
    args: [key, JSON.stringify(next), new Date().toISOString()],
  });
}

export async function ensureSalonDataBackupTable(): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS salon_data_backups (
      id                TEXT PRIMARY KEY,
      user_id           TEXT NOT NULL,
      entity            TEXT NOT NULL,
      location_id       TEXT NOT NULL DEFAULT 'main',
      data_kind         TEXT NOT NULL,
      data              TEXT NOT NULL,
      record_count      INTEGER,
      reason            TEXT NOT NULL,
      source_updated_at TEXT,
      created_at        TEXT NOT NULL
    )
  `);
  // Self-healing migration: CREATE TABLE IF NOT EXISTS above is a no-op once
  // the table already exists, so an older deployment of this table (created
  // back when this column was named "payload") never picks up a rename made
  // here in code — every write through backupExistingSalonData() (called
  // before nearly every salon_data/settings write) then fails outright with
  // "no column named data". Renaming in place on first use fixes it for good,
  // on this or any other environment/replica that's still on the old schema,
  // without a separate manual migration step.
  try {
    const cols = await db.execute(`PRAGMA table_info(salon_data_backups)`);
    const colNames = new Set(cols.rows.map(r => r.name as string));
    if (colNames.has("payload") && !colNames.has("data")) {
      await db.execute(`ALTER TABLE salon_data_backups RENAME COLUMN payload TO data`);
    }
  } catch (err) {
    console.error("[data-backup] Failed to migrate salon_data_backups.payload -> data:", err);
  }
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_salon_data_backups_user_created ON salon_data_backups (user_id, created_at DESC)`).catch(() => {});
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_salon_data_backups_entity_created ON salon_data_backups (entity, created_at DESC)`).catch(() => {});
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_salon_data_backups_reason_created ON salon_data_backups (reason, created_at)`).catch(() => {});
}

function quoteSqlIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export async function ensureDatabaseBackupTable(): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS database_backups (
      id          TEXT PRIMARY KEY,
      reason      TEXT NOT NULL,
      table_count INTEGER NOT NULL,
      total_rows  INTEGER NOT NULL,
      data        TEXT NOT NULL,
      created_at  TEXT NOT NULL
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_database_backups_created ON database_backups (created_at DESC)`).catch(() => {});
}

export async function createSalonDataBackup(input: {
  userId: string;
  entity: string;
  data: string;
  reason: BackupReason;
  sourceUpdatedAt?: string | null;
}): Promise<string> {
  await ensureSalonDataBackupTable();
  const id = backupId();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO salon_data_backups
            (id, user_id, entity, location_id, data_kind, data, record_count, reason, source_updated_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      input.userId,
      input.entity,
      locationIdFromEntity(input.entity, input.userId),
      dataKindFromEntity(input.entity),
      input.data,
      recordCountFor(input.data),
      input.reason,
      input.sourceUpdatedAt ?? null,
      now,
    ],
  });
  return id;
}

export async function backupExistingSalonData(entity: string, userId: string, reason: BackupReason = "before-write"): Promise<string | null> {
  await ensureSalonDataBackupTable();
  // Each copy is the whole entity blob (e.g. a salon's full client list). One per
  // save filled Turso's 5 GB free storage inside the 7-day window and blocked
  // every write, so "before-write" keeps at most one copy per entity per hour.
  if (reason === "before-write") {
    const recent = await db.execute({
      sql: "SELECT 1 FROM salon_data_backups WHERE entity = ? AND reason = 'before-write' AND created_at > ? LIMIT 1",
      args: [entity, new Date(Date.now() - 60 * 60 * 1000).toISOString()],
    });
    if (recent.rows.length > 0) return null;
  }
  const existing = await db.execute({
    sql: "SELECT data, updated_at FROM salon_data WHERE entity = ?",
    args: [entity],
  });
  if (existing.rows.length === 0) return null;
  return createSalonDataBackup({
    userId,
    entity,
    data: existing.rows[0].data as string,
    sourceUpdatedAt: (existing.rows[0].updated_at as string | undefined) ?? null,
    reason,
  });
}

export async function snapshotAllSalonData(reason: BackupReason = "manual-snapshot"): Promise<{ backupsCreated: number }> {
  await ensureSalonDataBackupTable();
  const rows = await db.execute("SELECT entity, data, updated_at FROM salon_data ORDER BY entity ASC");
  const users = await db.execute("SELECT id FROM users").catch(() => ({ rows: [] as Array<{ id: string }> }));
  const userIds = users.rows.map((row) => String(row.id)).sort((a, b) => b.length - a.length);
  let backupsCreated = 0;

  for (const row of rows.rows) {
    const entity = row.entity as string;
    const userId = userIds.find((id) => entity === id || entity.startsWith(`${id}_`)) ?? entity.split("_")[0];
    await createSalonDataBackup({
      userId,
      entity,
      data: row.data as string,
      sourceUpdatedAt: (row.updated_at as string | undefined) ?? null,
      reason,
    });
    backupsCreated++;
  }

  return { backupsCreated };
}

/**
 * The backup tables themselves are left out of the full archive. Including them
 * made every archive carry every earlier backup — salon_data_backups alone
 * reached gigabytes — until the archive grew too large to write and every
 * backup run (manual and daily) failed.
 */
const ARCHIVE_EXCLUDED_TABLES = ["database_backups", "salon_data_backups", "salon_backup_bundles"];

export async function snapshotFullDatabase(reason: BackupReason = "manual-snapshot"): Promise<DatabaseBackupArchive> {
  await ensureDatabaseBackupTable();
  const tables = await db.execute({ sql: `
    SELECT name, sql
    FROM sqlite_master
    WHERE type = 'table'
      AND name NOT LIKE 'sqlite_%'
      AND name NOT IN (${ARCHIVE_EXCLUDED_TABLES.map(() => "?").join(", ")})
    ORDER BY name ASC
  `, args: ARCHIVE_EXCLUDED_TABLES });

  const archiveTables: Array<{ name: string; schema: string | null; rows: unknown[] }> = [];
  let totalRows = 0;

  for (const table of tables.rows) {
    const name = String(table.name);
    const rows = await db.execute(`SELECT * FROM ${quoteSqlIdentifier(name)}`);
    archiveTables.push({
      name,
      schema: (table.sql as string | null) ?? null,
      rows: rows.rows,
    });
    totalRows += rows.rows.length;
  }

  const id = backupId();
  const createdAt = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO database_backups (id, reason, table_count, total_rows, data, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [id, reason, archiveTables.length, totalRows, JSON.stringify({ tables: archiveTables }), createdAt],
  });

  return { id, reason, tableCount: archiveTables.length, totalRows, createdAt };
}

export async function snapshotSalonDataForOwner(userId: string, reason: BackupReason = "before-account-delete"): Promise<{ backupsCreated: number }> {
  await ensureSalonDataBackupTable();
  const rows = await db.execute({
    // Keys are `${userId}` or `${userId}_…`; '`' is the character after '_', so the
    // range is exactly the `${userId}_` prefix — and, unlike LIKE, it uses the primary key.
    sql: "SELECT entity, data, updated_at FROM salon_data WHERE entity = ? OR (entity >= ? AND entity < ?)",
    args: [userId, `${userId}_`, `${userId}\``],
  });
  let backupsCreated = 0;
  for (const row of rows.rows) {
    await createSalonDataBackup({
      userId,
      entity: row.entity as string,
      data: row.data as string,
      sourceUpdatedAt: (row.updated_at as string | undefined) ?? null,
      reason,
    });
    backupsCreated++;
  }
  return { backupsCreated };
}

export async function restoreSalonDataBackup(backupIdToRestore: string): Promise<SalonDataBackupRow | null> {
  await ensureSalonDataBackupTable();
  const result = await db.execute({
    sql: `SELECT id, user_id, entity, location_id, data_kind, data, record_count, reason, source_updated_at, created_at
          FROM salon_data_backups
          WHERE id = ?`,
    args: [backupIdToRestore],
  });
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  const backup: SalonDataBackupRow = {
    id: row.id as string,
    userId: row.user_id as string,
    entity: row.entity as string,
    locationId: row.location_id as string,
    dataKind: row.data_kind as string,
    data: row.data as string,
    recordCount: row.record_count == null ? 0 : Number(row.record_count),
    reason: row.reason as BackupReason,
    sourceUpdatedAt: (row.source_updated_at as string | null) ?? null,
    createdAt: row.created_at as string,
  };

  await backupExistingSalonData(backup.entity, backup.userId, "before-write");
  await db.execute({
    sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)",
    args: [backup.entity, backup.data, new Date().toISOString()],
  });
  const restored = new Map<string, Set<string>>([[backup.dataKind, idsFromBackupData(backup.data)]]);
  await reviveRestoredKinds(backup.userId, backup.locationId, restored);
  invalidatePublicSalon(backup.userId);
  return backup;
}

// ── Bundled per-salon backups ──────────────────────────────────────────────
//
// snapshotAllSalonData() above writes one row per entity per salon (clients,
// appointments, staff, ...) — great for "undo my last edit", but it means a
// single salon with 11 data types shows up as 11 separate rows in any admin
// view, once per run. For "what did this salon's data look like on this day"
// that's noise, not signal. A bundle is the same underlying data, packaged as
// ONE row per salon per run — one thing to look at, one thing to restore.

export interface SalonBackupBundleSummary {
  id: string;
  userId: string;
  reason: BackupReason;
  entityCount: number;
  totalRecords: number;
  createdAt: string;
}

interface BundleEntity {
  entity: string;
  data: string;
  updatedAt: string | null;
}

export async function ensureSalonBackupBundleTable(): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS salon_backup_bundles (
      id            TEXT PRIMARY KEY,
      user_id       TEXT NOT NULL,
      reason        TEXT NOT NULL,
      entity_count  INTEGER NOT NULL,
      total_records INTEGER NOT NULL,
      data          TEXT NOT NULL,
      created_at    TEXT NOT NULL
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_salon_backup_bundles_user_created ON salon_backup_bundles (user_id, created_at DESC)`).catch(() => {});
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_salon_backup_bundles_reason_created ON salon_backup_bundles (reason, created_at)`).catch(() => {});
}

async function insertBundle(userId: string, entities: BundleEntity[], reason: BackupReason): Promise<string> {
  await ensureSalonBackupBundleTable();
  const id = backupId();
  const now = new Date().toISOString();
  const totalRecords = entities.reduce((sum, e) => sum + recordCountFor(e.data), 0);
  await db.execute({
    sql: `INSERT INTO salon_backup_bundles (id, user_id, reason, entity_count, total_records, data, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [id, userId, reason, entities.length, totalRecords, JSON.stringify({ entities }), now],
  });
  return id;
}

/** One bundle per salon that currently has data — used by the daily cron and the admin "Run Backup Now" button. */
export async function snapshotAllSalonBundles(reason: BackupReason = "manual-snapshot"): Promise<{ bundlesCreated: number }> {
  await ensureSalonBackupBundleTable();
  const rows = await db.execute("SELECT entity, data, updated_at FROM salon_data ORDER BY entity ASC");
  const users = await db.execute("SELECT id FROM users").catch(() => ({ rows: [] as Array<{ id: string }> }));
  const userIds = users.rows.map((row) => String(row.id)).sort((a, b) => b.length - a.length);

  const byUser = new Map<string, BundleEntity[]>();
  for (const row of rows.rows) {
    const entity = row.entity as string;
    const userId = userIds.find((id) => entity === id || entity.startsWith(`${id}_`)) ?? entity.split("_")[0];
    const list = byUser.get(userId) ?? [];
    list.push({ entity, data: row.data as string, updatedAt: (row.updated_at as string | undefined) ?? null });
    byUser.set(userId, list);
  }

  let bundlesCreated = 0;
  for (const [userId, entities] of byUser) {
    if (entities.length === 0) continue;
    await insertBundle(userId, entities, reason);
    bundlesCreated++;
  }
  return { bundlesCreated };
}

export async function listSalonBackupBundles(userId?: string, limit = 100): Promise<SalonBackupBundleSummary[]> {
  await ensureSalonBackupBundleTable();
  const result = await db.execute(
    userId
      ? { sql: `SELECT id, user_id, reason, entity_count, total_records, created_at FROM salon_backup_bundles WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`, args: [userId, limit] }
      : { sql: `SELECT id, user_id, reason, entity_count, total_records, created_at FROM salon_backup_bundles ORDER BY created_at DESC LIMIT ?`, args: [limit] },
  );
  return result.rows.map((row) => ({
    id: row.id as string,
    userId: row.user_id as string,
    reason: row.reason as BackupReason,
    entityCount: Number(row.entity_count),
    totalRecords: Number(row.total_records),
    createdAt: row.created_at as string,
  }));
}

export interface RestoredBundleSummary {
  id: string;
  userId: string;
  entityCount: number;
  recordCounts: Record<string, number>;
  createdAt: string;
}

/** Restores every entity in a bundle — a safety before-write copy of each entity's *current* data is taken first, same as the single-entity restore. */
export async function restoreSalonBackupBundle(bundleId: string): Promise<RestoredBundleSummary | null> {
  await ensureSalonBackupBundleTable();
  const result = await db.execute({
    sql: "SELECT id, user_id, entity_count, data, created_at FROM salon_backup_bundles WHERE id = ?",
    args: [bundleId],
  });
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  const userId = row.user_id as string;
  const parsed = JSON.parse(row.data as string) as { entities: BundleEntity[] };
  if (!parsed || !Array.isArray(parsed.entities) || parsed.entities.length === 0) {
    throw new Error("Backup contains no restorable entities.");
  }
  const now = new Date().toISOString();
  const restoredByLocation = new Map<string, RestoredIds>();
  const recordCounts: Record<string, number> = {};

  for (const entry of parsed.entities) {
    if (!entry || typeof entry.entity !== "string" || typeof entry.data !== "string") {
      throw new Error("Backup contains an invalid entity payload.");
    }
    await backupExistingSalonData(entry.entity, userId, "before-write");
    await db.execute({
      sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)",
      args: [entry.entity, entry.data, now],
    });
    const locationId = locationIdFromEntity(entry.entity, userId);
    const kind = dataKindFromEntity(entry.entity);
    const ids = idsFromBackupData(entry.data);
    const byKind = restoredByLocation.get(locationId) ?? new Map<string, Set<string>>();
    byKind.set(kind, ids);
    restoredByLocation.set(locationId, byKind);
    recordCounts[kind] = recordCountFor(entry.data);
  }
  for (const [locationId, restored] of restoredByLocation) {
    await reviveRestoredKinds(userId, locationId, restored);
  }
  invalidatePublicSalon(userId);

  return {
    id: row.id as string,
    userId,
    entityCount: Number(row.entity_count),
    recordCounts,
    createdAt: row.created_at as string,
  };
}

// Nightly full-database snapshots were once kept 30 days, which put ~30 copies
// of the whole database inside the database itself and filled Turso's 5 GB
// free storage. Keep 7 days here; longer history belongs on the owner's laptop.
// "manual-snapshot" is deliberate, so it is pruned on the same 7-day clock as the rest.
// "before-account-delete" is the safety net for a destructive action, kept 30
// days so a mistaken delete can still be undone — but a closed salon's data
// isn't held forever. Everything else grows unbounded otherwise —
// "before-write" alone was ~470 rows/week, later ~20,000 rows (4.8 GB) a week,
// which blocked all writes on 2026-12-09; it's now hourly-throttled and kept 3 days.
const RETENTION_DAYS: Partial<Record<BackupReason, number>> = {
  "before-write": 3,
  "scheduled-snapshot": 7,
  "manual-snapshot": 7,
  "before-account-delete": 30,
};

export interface BackupPruneResult {
  salonDataBackupsDeleted: number;
  databaseBackupsDeleted: number;
  salonBundlesDeleted: number;
}

export async function pruneOldBackups(): Promise<BackupPruneResult> {
  await ensureSalonDataBackupTable();
  await ensureDatabaseBackupTable();
  await ensureSalonBackupBundleTable();

  let salonDataBackupsDeleted = 0;
  let databaseBackupsDeleted = 0;
  let salonBundlesDeleted = 0;

  for (const [reason, days] of Object.entries(RETENTION_DAYS) as [BackupReason, number][]) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

    const salonResult = await db.execute({
      sql: "DELETE FROM salon_data_backups WHERE reason = ? AND created_at < ?",
      args: [reason, cutoff],
    });
    salonDataBackupsDeleted += Number(salonResult.rowsAffected ?? 0);

    const dbResult = await db.execute({
      sql: "DELETE FROM database_backups WHERE reason = ? AND created_at < ?",
      args: [reason, cutoff],
    });
    databaseBackupsDeleted += Number(dbResult.rowsAffected ?? 0);

    const bundleResult = await db.execute({
      sql: "DELETE FROM salon_backup_bundles WHERE reason = ? AND created_at < ?",
      args: [reason, cutoff],
    });
    salonBundlesDeleted += Number(bundleResult.rowsAffected ?? 0);
  }

  await ensureDeletedCopiesTable();
  await db.execute({
    sql: "DELETE FROM deleted_record_copies WHERE deleted_at < ?",
    args: [new Date(Date.now() - DELETED_COPY_DAYS * 24 * 60 * 60 * 1000).toISOString()],
  });

  return { salonDataBackupsDeleted, databaseBackupsDeleted, salonBundlesDeleted };
}

// ─── Deleted records (Admin → Backups → Deleted Records) ─────────────────────
// A tombstone (lib/deleted-records.ts) only holds an id, and the record itself
// is stripped from salon_data on the next write. So when a tombstone first
// arrives, a copy of the record is kept here, letting an admin put back one
// accidentally deleted client or invoice without rolling the whole salon back.

const DELETED_COPY_DAYS = 30;
// Parked carts are "deleted" on every checkout — not something anyone restores.
const NOT_RESTORABLE = new Set(["held_sales"]);

function salonDataKey(userId: string, locationId: string, entity: string): string {
  return locationId === "main" ? `${userId}_${entity}` : `${userId}_${locationId}_${entity}`;
}

export async function ensureDeletedCopiesTable(): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS deleted_record_copies (
      user_id     TEXT NOT NULL,
      location_id TEXT NOT NULL,
      entity      TEXT NOT NULL,
      record_id   TEXT NOT NULL,
      data        TEXT NOT NULL,
      deleted_at  TEXT NOT NULL,
      PRIMARY KEY (user_id, location_id, entity, record_id)
    )
  `);
}

/** Copies the just-tombstoned records out of salon_data before the next write strips them. */
export async function saveDeletedCopies(userId: string, locationId: string, tombstones: { id: string; entity: string; deletedAt: string }[]): Promise<void> {
  const byEntity = new Map<string, typeof tombstones>();
  for (const t of tombstones) {
    if (NOT_RESTORABLE.has(t.entity)) continue;
    byEntity.set(t.entity, [...(byEntity.get(t.entity) ?? []), t]);
  }
  if (byEntity.size === 0) return;
  await ensureDeletedCopiesTable();
  for (const [entity, list] of byEntity) {
    const row = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [salonDataKey(userId, locationId, entity)] });
    if (row.rows.length === 0) continue;
    const records = JSON.parse(row.rows[0].data as string) as { id?: unknown }[];
    if (!Array.isArray(records)) continue;
    const byId = new Map(records.map((r) => [String(r?.id ?? ""), r]));
    for (const t of list) {
      const record = byId.get(t.id);
      if (!record) continue;
      await db.execute({
        sql: `INSERT OR REPLACE INTO deleted_record_copies (user_id, location_id, entity, record_id, data, deleted_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [userId, locationId, entity, t.id, JSON.stringify(record), t.deletedAt],
      });
    }
  }
}

export interface DeletedRecordSummary {
  locationId: string;
  entity: string;
  recordId: string;
  label: string;
  detail: string;
  deletedAt: string;
}

export async function listDeletedRecords(userId: string): Promise<DeletedRecordSummary[]> {
  await ensureDeletedCopiesTable();
  const result = await db.execute({
    sql: `SELECT location_id, entity, record_id, data, deleted_at FROM deleted_record_copies
          WHERE user_id = ? ORDER BY deleted_at DESC LIMIT 500`,
    args: [userId],
  });
  return result.rows.map((row) => {
    let r: Record<string, unknown> = {};
    try { r = JSON.parse(row.data as string) as Record<string, unknown>; } catch { /* unreadable copy — still listed */ }
    const text = (...keys: string[]) => keys.map((k) => r[k]).find((v) => typeof v === "string" && v.trim()) as string | undefined;
    const amount = ["total", "totalAmount", "amount", "price"].map((k) => r[k]).find((v) => typeof v === "number");
    return {
      locationId: row.location_id as string,
      entity: row.entity as string,
      recordId: row.record_id as string,
      label: text("name", "clientName", "description", "title", "category") ?? (row.record_id as string),
      detail: [r.number ? `#${r.number}` : "", text("phone", "clientPhone") ?? "", amount != null ? `Rs ${amount.toLocaleString()}` : "", text("date") ?? ""]
        .filter(Boolean).join(" · "),
      deletedAt: row.deleted_at as string,
    };
  });
}

/**
 * Puts one deleted record back and marks its tombstone restored. The tombstone
 * stays (stamped newer) rather than being removed: devices union their
 * tombstone lists, so a removed one would be pushed straight back by the next
 * device to sync, while a newer restored copy wins that merge everywhere.
 */
export async function restoreDeletedRecord(userId: string, locationId: string, entity: string, recordId: string): Promise<boolean> {
  await ensureDeletedCopiesTable();
  const copy = await db.execute({
    sql: "SELECT data FROM deleted_record_copies WHERE user_id = ? AND location_id = ? AND entity = ? AND record_id = ?",
    args: [userId, locationId, entity, recordId],
  });
  if (copy.rows.length === 0) return false;
  const now = new Date().toISOString();
  const record = { ...(JSON.parse(copy.rows[0].data as string) as Record<string, unknown>), _updatedAt: now };

  const listKey = salonDataKey(userId, locationId, entity);
  await backupExistingSalonData(listKey, userId);
  const current = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [listKey] });
  const list = current.rows.length ? JSON.parse(current.rows[0].data as string) as { id?: unknown }[] : [];
  const kept = Array.isArray(list) ? list.filter((r) => String(r?.id ?? "") !== recordId) : [];
  await db.execute({
    sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)",
    args: [listKey, JSON.stringify([record, ...kept]), now],
  });

  const tombKey = salonDataKey(userId, locationId, "deleted_records");
  const tombRow = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [tombKey] });
  if (tombRow.rows.length) {
    const tombstones = JSON.parse(tombRow.rows[0].data as string) as { id?: string; entity?: string }[];
    await db.execute({
      sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)",
      args: [tombKey, JSON.stringify(tombstones.map((t) => (t.id === recordId && t.entity === entity ? { ...t, restoredAt: now, _updatedAt: now } : t))), now],
    });
  }

  await db.execute({
    sql: "DELETE FROM deleted_record_copies WHERE user_id = ? AND location_id = ? AND entity = ? AND record_id = ?",
    args: [userId, locationId, entity, recordId],
  });
  invalidatePublicSalon(userId);
  return true;
}

/**
 * Encrypts rows written before DATA_ENCRYPTION_KEY was set (see
 * lib/data-crypto.ts). Bounded per run so the nightly cron stays inside its
 * time limit; whole-database archives are big, so few of those at a time.
 * Active salons don't wait for this — their next save re-writes encrypted.
 */
export async function encryptPlaintextRows(): Promise<number> {
  if (!encryptionEnabled()) return 0;
  const tables: [table: string, key: string, column: string, limit: number][] = [
    ["salon_data", "entity", "data", 1000],
    ["salon_data_backups", "id", "data", 1000],
    ["salon_backup_bundles", "id", "data", 200],
    ["database_backups", "id", "data", 3],
    ["wa_pos_receipt_queue", "id", "invoice_json", 1000],
    ["deleted_record_copies", "rowid", "data", 1000],
  ];
  let encrypted = 0;
  for (const [table, key, column, limit] of tables) {
    try {
      const rows = await db.execute({
        sql: `SELECT ${key} AS k, ${column} AS v FROM ${table} WHERE ${column} NOT LIKE 'enc:v1:%' LIMIT ?`,
        args: [limit],
      });
      for (const row of rows.rows) {
        await db.execute({ sql: `UPDATE ${table} SET ${column} = ? WHERE ${key} = ?`, args: [encryptValue(String(row.v)), row.k] });
        encrypted++;
      }
    } catch (err) {
      // A table that doesn't exist yet has nothing to encrypt.
      if (!String(err).includes("no such table")) throw err;
    }
  }
  return encrypted;
}
