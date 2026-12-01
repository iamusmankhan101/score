import { NextRequest, NextResponse } from "next/server";
import { resolveActor, isSalonAdmin } from "@/lib/api-auth";
import { readSalonSettings, saveSalonSettings } from "@/lib/lead-integrations-server";
import { db } from "@/lib/db";

function mask(value?: string) { return value ? `••••${value.slice(-4)}` : null; }

export async function GET(req: NextRequest) {
  const actor = await resolveActor(req);
  if (!actor || !isSalonAdmin(actor)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  const settings = await readSalonSettings(actor.userId);
  const fb = settings.leadIntegrations?.facebook;
  const row = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [`${actor.userId}_leads`] });
  let leads: Array<{ source?: string; createdAt?: string }> = [];
  try { leads = row.rows.length ? (JSON.parse(row.rows[0].data as string) as Array<{ source?: string; createdAt?: string }>).filter((lead) => lead.source === "Facebook" || lead.source === "Instagram") : []; } catch { /* malformed lead data should not break status */ }
  return NextResponse.json({ ok: true, connected: !!fb?.connectedAt, pageId: fb?.pageId || null, pageName: fb?.pageName || null, connectedAt: fb?.connectedAt || null, callbackUrl: fb?.callbackUrl || null, appSecret: mask(fb?.appSecret), pageToken: mask(fb?.pageToken), lastLead: leads.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]?.createdAt || null, leadCount: leads.length });
}

export async function DELETE(req: NextRequest) {
  const actor = await resolveActor(req);
  if (!actor || !isSalonAdmin(actor)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  const settings = await readSalonSettings(actor.userId);
  const fb = settings.leadIntegrations?.facebook;
  if (fb?.pageId && fb.pageToken) {
    const graph = process.env.FB_GRAPH_URL || "https://graph.facebook.com/v21.0";
    await fetch(`${graph}/${fb.pageId}/subscribed_apps?access_token=${encodeURIComponent(fb.pageToken)}`, { method: "DELETE" }).catch(() => {});
  }
  const next = { ...settings, leadIntegrations: { ...settings.leadIntegrations, facebook: undefined } };
  await saveSalonSettings(actor.userId, next);
  return NextResponse.json({ ok: true });
}
