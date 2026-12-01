import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { backupExistingSalonData } from "@/lib/data-backup";

type Settings = { leadIntegrations?: { facebook?: { pageId?: string; appSecret?: string; pageToken?: string; verifyToken?: string } } };
const graph = process.env.FB_GRAPH_URL || "https://graph.facebook.com/v21.0";

async function configs(): Promise<Array<{ salonId: string; fb: NonNullable<NonNullable<Settings["leadIntegrations"]>["facebook"]> }>> {
  const rows = await db.execute("SELECT entity, data FROM salon_data WHERE entity LIKE '%_settings'");
  const out: Array<{ salonId: string; fb: NonNullable<NonNullable<Settings["leadIntegrations"]>["facebook"]> }> = [];
  for (const row of rows.rows) {
    try {
      const data = JSON.parse(row.data as string) as Settings;
      const fb = data.leadIntegrations?.facebook;
      if (fb?.pageId || fb?.verifyToken || fb?.appSecret) out.push({ salonId: String(row.entity).replace(/_settings$/, ""), fb });
    } catch { /* ignore malformed settings */ }
  }
  return out;
}

function validSignature(raw: string, signature: string | null, secret: string): boolean {
  if (!signature?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const given = signature.slice(7);
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export async function GET(req: NextRequest) {
  const verify = req.nextUrl.searchParams.get("hub.verify_token") || "";
  const challenge = req.nextUrl.searchParams.get("hub.challenge") || "";
  const match = (await configs()).find((c) => c.fb.verifyToken === verify);
  return match ? new Response(challenge, { status: 200 }) : new Response("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  let body: { entry?: Array<{ id?: string; changes?: Array<{ field?: string; value?: { leadgen_id?: string; page_id?: string } }> }> };
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  const all = await configs();
  const pageId = body.entry?.flatMap((entry) => entry.changes ?? []).map((c) => c.value?.page_id).find(Boolean);
  const config = all.find((c) => !pageId || c.fb.pageId === pageId) || (all.length === 1 ? all[0] : undefined);
  if (!config?.fb.appSecret || !validSignature(raw, req.headers.get("x-hub-signature-256"), config.fb.appSecret)) return NextResponse.json({ ok: false }, { status: 401 });

  for (const entry of body.entry ?? []) for (const change of entry.changes ?? []) {
    if (change.field !== "leadgen" || !change.value?.leadgen_id || !config.fb.pageToken) continue;
    const response = await fetch(`${graph}/${encodeURIComponent(change.value.leadgen_id)}?fields=field_data,campaign_id,campaign_name,adset_name,ad_name,form_id,platform&access_token=${encodeURIComponent(config.fb.pageToken)}`);
    if (!response.ok) continue;
    const data = await response.json() as { field_data?: Array<{ name: string; values?: string[] }>; campaign_id?: string; campaign_name?: string; adset_name?: string; ad_name?: string; form_id?: string; platform?: string };
    const fields = Object.fromEntries((data.field_data ?? []).map((field) => [field.name, field.values?.[0] || ""]));
    const now = new Date().toISOString();
    const lead = { id: `fb_${change.value.leadgen_id}`, name: fields.full_name || fields.first_name || "Facebook lead", phone: fields.phone_number || fields.whatsapp_number || "", email: fields.email || undefined, source: data.platform === "ig" ? "Instagram" : "Facebook", campaign: data.campaign_name, campaignId: data.campaign_id, adset: data.adset_name, ad: data.ad_name, formId: data.form_id, city: fields.city, customFields: Object.fromEntries(Object.entries(fields).filter(([key]) => !["full_name", "first_name", "phone_number", "whatsapp_number", "email", "city"].includes(key))), stage: "new", createdAt: now, updatedAt: now };
    const key = `${config.salonId}_leads`;
    const existing = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [key] });
    let leads: Array<{ id?: string }> = [];
    try { leads = existing.rows.length ? JSON.parse(existing.rows[0].data as string) : []; } catch { /* start clean */ }
    if (leads.some((item) => item.id === lead.id)) continue;
    await backupExistingSalonData(key, config.salonId);
    await db.execute({ sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)", args: [key, JSON.stringify([lead, ...leads]), now] });
  }
  return NextResponse.json({ ok: true });
}
