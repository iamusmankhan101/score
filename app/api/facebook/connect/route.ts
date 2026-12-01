import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { resolveActor, isSalonAdmin } from "@/lib/api-auth";
import { readSalonSettings, saveSalonSettings } from "@/lib/lead-integrations-server";

const graphBase = () => process.env.FB_GRAPH_URL || "https://graph.facebook.com/v21.0";
async function graph(path: string, params: Record<string, string>, method = "GET") {
  const query = new URLSearchParams(params);
  const response = await fetch(`${graphBase()}/${path}?${query}`, { method });
  const data = await response.json().catch(() => ({})) as { error?: { message?: string }; [key: string]: unknown };
  if (!response.ok || data.error) throw new Error(String(data.error?.message || response.statusText));
  return data;
}

export async function POST(req: NextRequest) {
  const actor = await resolveActor(req);
  if (!actor || !isSalonAdmin(actor)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({})) as { appSecret?: string; token?: string; publicUrl?: string; pageId?: string };
  const settings = await readSalonSettings(actor.userId);
  const previous = settings.leadIntegrations?.facebook;
  const appSecret = String(body.appSecret || previous?.appSecret || "").trim();
  const token = String(body.token || "").trim();
  const publicUrl = String(body.publicUrl || req.nextUrl.origin).replace(/\/+$/, "");
  if (!appSecret || !token) return NextResponse.json({ ok: false, error: "App secret and access token are required." }, { status: 400 });
  if (!/^https:\/\/[^/]+$/.test(publicUrl) || /localhost|127\.0\.0\.1/.test(publicUrl)) return NextResponse.json({ ok: false, error: "Facebook needs a public HTTPS address." }, { status: 400 });

  try {
    const app = await graph("app", { access_token: token });
    const appId = String(app.id || "");
    const debug = await graph("debug_token", { input_token: token, access_token: `${appId}|${appSecret}` });
    const info = debug.data as { is_valid?: boolean; type?: string; scopes?: string[]; expires_at?: number } | undefined;
    if (!info?.is_valid) throw new Error("That Facebook access token is not valid.");
    const required = ["leads_retrieval", "pages_show_list", "pages_manage_metadata"];
    const missing = required.filter((permission) => !(info.scopes || []).includes(permission));
    if (info.type === "USER" && missing.length) throw new Error(`Token is missing permissions: ${missing.join(", ")}`);

    let page: { id: string; name: string; access_token: string };
    if (info.type === "USER") {
      const long = await graph("oauth/access_token", { grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: token });
      const pages = (await graph("me/accounts", { fields: "id,name,access_token", access_token: String(long.access_token) })).data as Array<{ id: string; name: string; access_token: string }> | undefined;
      if (!pages?.length) throw new Error("This Facebook account does not manage any Page.");
      if (!body.pageId && pages.length > 1) return NextResponse.json({ ok: false, pages: pages.map((item) => ({ id: item.id, name: item.name })) });
      const selected = pages.find((item) => item.id === body.pageId) || pages[0];
      page = selected;
    } else if (info.type === "PAGE") {
      const me = await graph("me", { fields: "id,name", access_token: token });
      page = { id: String(me.id), name: String(me.name), access_token: token };
    } else throw new Error("Use a Facebook user or Page access token.");

    const verifyToken = previous?.verifyToken || crypto.randomBytes(16).toString("hex");
    const callbackUrl = `${publicUrl}/api/webhooks/facebook`;
    const facebook = { pageId: page.id, pageName: page.name, appId, appSecret, pageToken: page.access_token, verifyToken, callbackUrl };
    await saveSalonSettings(actor.userId, { ...settings, leadIntegrations: { ...settings.leadIntegrations, facebook } });
    await graph(`${appId}/subscriptions`, { object: "page", callback_url: callbackUrl, verify_token: verifyToken, fields: "leadgen", include_values: "true", access_token: `${appId}|${appSecret}` }, "POST");
    await graph(`${page.id}/subscribed_apps`, { subscribed_fields: "leadgen", access_token: page.access_token }, "POST");
    await saveSalonSettings(actor.userId, { ...settings, leadIntegrations: { ...settings.leadIntegrations, facebook: { ...facebook, connectedAt: new Date().toISOString() } } });
    return NextResponse.json({ ok: true, pageName: page.name });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Facebook connection failed." }, { status: 400 });
  }
}
