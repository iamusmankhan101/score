import { NextRequest, NextResponse } from "next/server";
import { resolveActor, isSalonAdmin } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { backupExistingSalonData } from "@/lib/data-backup";
import { readSalonSettings } from "@/lib/lead-integrations-server";

const graph = process.env.FB_GRAPH_URL || "https://graph.facebook.com/v21.0";

async function getGraph(path: string, params: Record<string, string>) {
  const query = new URLSearchParams(params);
  const response = await fetch(`${graph}/${path}?${query}`);
  const data = await response.json().catch(() => ({})) as { error?: { message?: string }; [key: string]: unknown };
  if (!response.ok || data.error) throw new Error(String(data.error?.message || response.statusText));
  return data;
}

export async function POST(req: NextRequest) {
  const actor = await resolveActor(req);
  if (!actor || !isSalonAdmin(actor)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  const settings = await readSalonSettings(actor.userId);
  const facebook = settings.leadIntegrations?.facebook;
  if (!facebook?.pageId || !facebook.pageToken) return NextResponse.json({ ok: false, error: "Connect a Facebook Page first." }, { status: 400 });

  try {
    const forms = await getGraph(`${facebook.pageId}/leadgen_forms`, { fields: "id", limit: "100", access_token: facebook.pageToken });
    const formRows = (forms.data || []) as Array<{ id?: string }>;
    const fetched: Array<Record<string, unknown>> = [];
    for (const form of formRows) {
      if (!form.id) continue;
      const leads = await getGraph(`${form.id}/leads`, { fields: "field_data,created_time,id,form_id,platform", limit: "100", access_token: facebook.pageToken });
      for (const item of (leads.data || []) as Array<{ id?: string; created_time?: string; form_id?: string; platform?: string; field_data?: Array<{ name: string; values?: string[] }> }>) {
        if (!item.id) continue;
        const fields = Object.fromEntries((item.field_data || []).map((field) => [field.name, field.values?.[0] || ""]));
        const now = item.created_time || new Date().toISOString();
        fetched.push({ id: `fb_${item.id}`, name: fields.full_name || fields.first_name || "Facebook lead", phone: fields.phone_number || fields.whatsapp_number || "", email: fields.email || undefined, source: item.platform === "ig" ? "Instagram" : "Facebook", formId: item.form_id || form.id, city: fields.city, customFields: Object.fromEntries(Object.entries(fields).filter(([key]) => !["full_name", "first_name", "phone_number", "whatsapp_number", "email", "city"].includes(key))), stage: "new", createdAt: now, updatedAt: now });
      }
    }

    const key = `${actor.userId}_leads`;
    const existing = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [key] });
    let current: Array<Record<string, unknown>> = [];
    try { current = existing.rows.length ? JSON.parse(existing.rows[0].data as string) : []; } catch { /* start clean */ }
    const byId = new Map(current.map((lead) => [String(lead.id), lead]));
    fetched.forEach((lead) => { if (!byId.has(String(lead.id))) byId.set(String(lead.id), lead); });
    const merged = [...byId.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    await backupExistingSalonData(key, actor.userId);
    await db.execute({ sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)", args: [key, JSON.stringify(merged), new Date().toISOString()] });
    return NextResponse.json({ ok: true, imported: merged.length - current.length });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Facebook lead sync failed." }, { status: 400 });
  }
}
