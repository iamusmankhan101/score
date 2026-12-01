import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { backupExistingSalonData } from "@/lib/data-backup";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const MAX = 240;
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, x-api-key, x-salon-lead-key" };

function text(value: unknown, max = MAX): string {
  return String(value ?? "").trim().slice(0, max);
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const row = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [key] });
  if (!row.rows.length) return fallback;
  try { return JSON.parse(row.rows[0].data as string) as T; } catch { return fallback; }
}

/** Website forms post here. The key is salon-specific and shown in Leads → Integrations. */
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const limit = await rateLimit("public-leads", ip, { maxAttempts: 30, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 });
  if (limit.blocked) return NextResponse.json({ ok: false, error: "Too many enquiries. Please try again later." }, { status: 429, headers: corsHeaders });

  let body: Record<string, unknown>;
  try {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      body = Object.fromEntries([...form.entries()].map(([key, value]) => [key, typeof value === "string" ? value : value.name]));
    } else {
      body = await req.json() as Record<string, unknown>;
    }
  } catch { return NextResponse.json({ ok: false, error: "Invalid form data." }, { status: 400, headers: corsHeaders }); }
  const salonId = text(body.salonId, 100);
  const key = text(req.headers.get("x-api-key") || req.headers.get("x-salon-lead-key") || body.websiteKey, 180);
  if (!salonId || !key) return NextResponse.json({ ok: false, error: "salonId and website key are required." }, { status: 400, headers: corsHeaders });

  const settings = await readJson<Record<string, unknown>>(`${salonId}_settings`, {});
  const configured = (settings.leadIntegrations as { websiteKey?: unknown } | undefined)?.websiteKey;
  if (!configured || key !== String(configured)) return NextResponse.json({ ok: false, error: "Invalid website key." }, { status: 401, headers: corsHeaders });

  const name = text(body.name || body.full_name || body.fullName, 120);
  const phone = text(body.phone || body.mobile || body.telephone, 60);
  if (!name || !phone) return NextResponse.json({ ok: false, error: "Name and phone are required." }, { status: 400, headers: corsHeaders });

  const now = new Date().toISOString();
  const lead = {
    id: `lead_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name, phone, email: text(body.email, 180) || undefined,
    source: text(body.source, 40) || "Website", campaign: text(body.campaign, 160) || undefined,
    referrer: text(body.referrer, 240) || undefined, interest: text(body.interest, 180) || undefined,
    notes: text(body.notes || body.message || body.comments, 1000) || undefined, stage: "new", createdAt: now, updatedAt: now,
  };
  const keyName = `${salonId}_leads`;
  const existing = await readJson<Record<string, unknown>[]>(keyName, []);
  const externalId = text(body.ext_id || body.externalId, 180);
  if (externalId) {
    const duplicate = existing.find((item) => String(item.externalId || item.ext_id || "") === externalId);
    if (duplicate) return NextResponse.json({ ok: true, id: duplicate.id, duplicate: true }, { headers: corsHeaders });
  }
  (lead as Record<string, unknown>).externalId = externalId || undefined;
  await backupExistingSalonData(keyName, salonId);
  await db.execute({ sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)", args: [keyName, JSON.stringify([lead, ...existing]), now] });
  return NextResponse.json({ ok: true, id: lead.id }, { headers: corsHeaders });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders });
}
