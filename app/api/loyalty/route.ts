/**
 * /api/loyalty
 *
 * GET  — fetch loyalty transaction history for the authenticated caller
 * POST { data }  — upsert full history array
 *
 * Stored in salon_data table under key "{userId}_loyalty_history", where
 * userId is always resolved from the caller's own session.
 */

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { resolveActor, wrongAccount } from "@/lib/api-auth";
import { backupExistingSalonData } from "@/lib/data-backup";

// Same tombstones /api/db enforces. This route overwrites the whole list, so without
// them any device still holding a deleted entry puts it straight back.
async function deletedIds(userId: string, locationId: string): Promise<Set<string>> {
  const key = locationId === "main" ? `${userId}_deleted_records` : `${userId}_${locationId}_deleted_records`;
  try {
    const row = (await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [key] })).rows[0];
    const list = row ? JSON.parse(row.data as string) as { id?: unknown; entity?: unknown; restoredAt?: unknown }[] : [];
    return new Set(list.filter((t) => t?.entity === "loyalty_history" && t.id && !t.restoredAt).map((t) => String(t.id)));
  } catch {
    return new Set();
  }
}
const live = (deleted: Set<string>) => (r: unknown) => !deleted.has(String((r as { id?: unknown })?.id));

async function ensureTable() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS salon_data (
      entity     TEXT PRIMARY KEY,
      data       TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
}

export async function GET(req: NextRequest) {
  const requestedLocationId = req.nextUrl.searchParams.get("locationId") || "main";
  const actor = await resolveActor(req, requestedLocationId);
  if (!actor) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const mismatch = wrongAccount(req.nextUrl.searchParams.get("userId"), actor);
  if (mismatch) return mismatch;
  const { userId, locationId } = actor;

  try {
    await ensureTable();
    const result = await db.execute({
      sql: "SELECT data FROM salon_data WHERE entity = ?",
      args: [locationId === "main" ? `${userId}_loyalty_history` : `${userId}_${locationId}_loyalty_history`],
    });
    if (result.rows.length === 0) return Response.json({ ok: true, data: [] });
    const list = JSON.parse(result.rows[0].data as string) as unknown;
    const deleted = await deletedIds(userId, locationId);
    return Response.json({ ok: true, data: Array.isArray(list) ? list.filter(live(deleted)) : list });
  } catch (err) {
    console.error("[loyalty] GET error:", err);
    return Response.json({ ok: true, data: [] });
  }
}

export async function POST(req: NextRequest) {
  let body: { locationId?: string; userId?: string; data: unknown[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid body" }, { status: 400 });
  }

  const { data } = body;
  if (!Array.isArray(data)) return Response.json({ ok: false, error: "Missing fields" }, { status: 400 });

  const actor = await resolveActor(req, body.locationId || "main");
  if (!actor) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const mismatch = wrongAccount(body.userId, actor);
  if (mismatch) return mismatch;
  const { userId, locationId } = actor;

  try {
    await ensureTable();
    const key = locationId === "main" ? `${userId}_loyalty_history` : `${userId}_${locationId}_loyalty_history`;
    await backupExistingSalonData(key, userId);
    await db.execute({
      sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)",
      args: [
        key,
        JSON.stringify(data.filter(live(await deletedIds(userId, locationId)))),
        new Date().toISOString(),
      ],
    });
    return Response.json({ ok: true });
  } catch (err) {
    console.error("[loyalty] POST error:", err);
    return Response.json({ ok: false, error: "DB write failed" }, { status: 500 });
  }
}
