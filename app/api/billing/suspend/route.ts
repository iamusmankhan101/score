/**
 * POST /api/billing/suspend
 * Admin-only: manually suspends a salon's billing, the same state the billing
 * cron sets for an unpaid invoice (the owner sees the payment lock screen).
 * Lifted with /api/billing/unsuspend.
 */

import { NextRequest } from "next/server";
import { ensureBillingTables, getBillingUser, suspendUser } from "@/lib/billing-db";
import { requireAdmin } from "@/lib/api-auth";

export async function POST(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 403 });
  }

  let body: { userId?: string; reason?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request body." }, { status: 400 });
  }
  if (!body.userId) return Response.json({ ok: false, error: "Missing userId." }, { status: 400 });

  try {
    await ensureBillingTables();
    if (!(await getBillingUser(body.userId))) {
      return Response.json({ ok: false, error: "This salon has no billing record yet." }, { status: 404 });
    }
    const reason = body.reason?.trim().slice(0, 300) || "Suspended by Salon Central admin";
    await suspendUser(body.userId, reason);
    return Response.json({ ok: true, reason });
  } catch (err) {
    console.error("[billing/suspend] Error:", err);
    return Response.json({ ok: false, error: "Failed to suspend account." }, { status: 500 });
  }
}
