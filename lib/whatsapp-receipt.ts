import { advanceThanks, isAdvanceInvoice, type SalonInvoice } from "@/lib/salon-invoices";
import { settingsStore } from "@/lib/settings-store";
import { fillTemplate, normalizePhone } from "@/lib/whatsapp-scheduler";
import { stampProgressLine, type LoyaltySettings } from "@/lib/loyalty";
import { getStoredServices } from "@/lib/storage";

export type ReceiptQueueResult = "queued" | "failed" | "skipped";

/** Leads the caption when an edited invoice is sent again, so the client knows which copy counts. */
const UPDATED_INVOICE_TEXT = "Your invoice has been updated. Please find the revised copy attached — it replaces the one sent earlier.";

let bookingUrlCache: Promise<string> | null = null;
/** The salon's /book/<slug> link, fetched once per page load ("" if it can't be had). */
export function getBookingUrl(): Promise<string> {
  bookingUrlCache ??= fetch("/api/booking-link", { cache: "no-store" })
    .then((r) => r.json() as Promise<{ ok?: boolean; url?: string }>)
    .then((d) => (d.ok && d.url) || "")
    .catch(() => { bookingUrlCache = null; return ""; });
  return bookingUrlCache;
}

/** Stamp-card progress plus a "book next visit" link, for after a sale. "" when stamp mode is off. */
export async function stampReceiptText(stamps: number): Promise<string> {
  const ls = settingsStore.loyalty as LoyaltySettings;
  const line = stampProgressLine(stamps, ls, getStoredServices().find((x) => x.id === ls.stampServiceId)?.name);
  if (!line) return "";
  const url = await getBookingUrl();
  return url ? `${line}\nBook your next visit: ${url}` : line;
}

/**
 * Queues the invoice PDF to the client on WhatsApp (see /api/whatsapp/queue-pos-receipt).
 *
 * `resend` is for an invoice that was edited after it went out: the queue keeps
 * one row per invoice and normally refuses to send a row twice, which would
 * leave the client holding the old figures.
 */
export async function queueInvoiceReceipt(
  invoice: SalonInvoice,
  client: { name: string; phone?: string; loyaltyStamps?: number },
  opts: { resend?: boolean } = {},
): Promise<ReceiptQueueResult> {
  if (!client.phone) return "skipped";
  const ws = settingsStore.wasender as { enabled?: boolean; autoPosThankYou?: boolean };
  if (ws.enabled === false) return "skipped";

  const salon = settingsStore.salon as { name: string; phone: string; email: string; address: string; logo?: string };
  let thankYouText = "";
  if (opts.resend) {
    thankYouText = UPDATED_INVOICE_TEXT;
  } else {
    // The thank-you text is prepended to the invoice caption so the client gets
    // one WhatsApp message (PDF + caption), not two separate texts back to back.
    const thankYouTpl = (settingsStore.whatsapp as { posThankYou?: string }).posThankYou;
    if (isAdvanceInvoice(invoice)) {
      thankYouText = advanceThanks(client.name, salon.name); // not "thanks for visiting today" — nothing has been done yet
    } else if (ws.autoPosThankYou !== false && thankYouTpl) {
      thankYouText = fillTemplate(thankYouTpl, { name: client.name, salon_name: salon.name });
    }
    // Only a sale that just updated the client's stamps passes their balance.
    if (!isAdvanceInvoice(invoice) && "loyaltyStamps" in client) {
      const stamps = await stampReceiptText(client.loyaltyStamps ?? 0);
      if (stamps) thankYouText = thankYouText ? `${thankYouText}\n\n${stamps}` : stamps;
    }
  }

  try {
    const response = await fetch("/api/whatsapp/queue-pos-receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invoice,
        salon,
        phone: normalizePhone(client.phone),
        providerConfig: settingsStore.wasender,
        thankYouText,
        resend: !!opts.resend,
      }),
    });
    const result = await response.json() as { ok?: boolean };
    return result.ok && response.ok ? "queued" : "failed";
  } catch {
    return "failed";
  }
}
