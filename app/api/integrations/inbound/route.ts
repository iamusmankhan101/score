import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { resolveActor, isSalonAdmin } from "@/lib/api-auth";
import { readSalonSettings, saveSalonSettings } from "@/lib/lead-integrations-server";

function mask(value?: string) { return value ? `••••••••${value.slice(-4)}` : null; }

export async function GET(req: NextRequest) {
  const actor = await resolveActor(req);
  if (!actor || !isSalonAdmin(actor)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  const settings = await readSalonSettings(actor.userId);
  const key = settings.leadIntegrations?.websiteKey;
  return NextResponse.json({ ok: true, salonId: actor.userId, key: mask(key), configured: !!key, endpoint: `${req.nextUrl.origin}/api/inbound` });
}

export async function POST(req: NextRequest) {
  const actor = await resolveActor(req);
  if (!actor || !isSalonAdmin(actor)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  const settings = await readSalonSettings(actor.userId);
  const websiteKey = crypto.randomBytes(24).toString("hex");
  await saveSalonSettings(actor.userId, { ...settings, leadIntegrations: { ...settings.leadIntegrations, websiteKey } });
  return NextResponse.json({ ok: true, key: websiteKey });
}
