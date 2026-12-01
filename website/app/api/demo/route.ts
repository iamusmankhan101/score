import { NextRequest, NextResponse } from "next/server";

const submittedEmails = new Set<string>();

export async function POST(req: NextRequest) {
  const body = await req.json();
  // Cap lengths: these go straight into the Google Sheet.
  const [name, email, phone] = [body.name, body.email, body.phone].map((v) => String(v ?? "").trim().slice(0, 200));
  const datetime = String(body.datetime || "Not specified").slice(0, 100);

  if (!name || !email || !phone) {
    return NextResponse.json({ error: "Name, email, and phone are required." }, { status: 400 });
  }

  const normalizedEmail = email.toLowerCase().trim();
  if (submittedEmails.has(normalizedEmail)) {
    return NextResponse.json(
      { error: "This email has already been registered. We'll be in touch soon!" },
      { status: 409 }
    );
  }

  const submittedAt = new Date().toLocaleString("en-PK", { timeZone: "Asia/Karachi" });

  // Keep the inbound key on the website server. Never expose it in the browser.
  const inboundUrl = (process.env.SALON_CENTRAL_INBOUND_URL || "https://app.saloncentral.xyz/api/inbound").replace(/\/$/, "");
  const salonId = process.env.SALON_CENTRAL_SALON_ID?.trim();
  const websiteKey = process.env.SALON_CENTRAL_WEBSITE_KEY?.trim();

  if (salonId && websiteKey) {
    try {
      const inbound = await fetch(inboundUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": websiteKey },
        body: JSON.stringify({
          salonId,
          name,
          email,
          phone,
          source: "Website",
          campaign: "Salon Central website demo",
          interest: "Salon Central demo",
          notes: `Preferred date and time: ${datetime}`,
          ext_id: `saloncentral-demo-${normalizedEmail}`,
        }),
        cache: "no-store",
      });
      if (!inbound.ok) console.error("Salon Central inbound lead error:", await inbound.text());
    } catch (err) {
      console.error("Salon Central inbound lead request failed:", err);
    }
  } else {
    console.warn("Salon Central inbound lead integration is not configured for the website deployment.");
  }

  // ── 1. Save to Google Sheets via Apps Script ───────────────
  try {
    await fetch(process.env.GOOGLE_SCRIPT_URL!, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, phone, datetime, submittedAt }),
    });
  } catch (err) {
    console.error("Google Sheets error:", err);
  }

  submittedEmails.add(normalizedEmail);
  return NextResponse.json({ success: true });
}
