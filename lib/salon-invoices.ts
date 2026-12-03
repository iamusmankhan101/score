// ─── Salon Client Invoicing ────────────────────────────────────────────────────
// These invoices are issued by the salon TO its clients (distinct from the
// platform subscription invoices in lib/invoices.ts which are issued by Salon Central
// TO the salon owner).

import type { PaymentMethod } from "@/lib/types";
import { persistEntity, recordDeletions } from "@/lib/turso-sync";
import { locationUserKey } from "@/lib/locations";
import { cacheGet } from "@/lib/sync-records";
import { linkBalanceReceipts } from "./invoice-revenue";

export type SalonInvoiceStatus = "paid" | "unpaid" | "partial";

export type SalonInvoiceItemType = "service" | "product";

export interface SalonInvoiceItem {
  id: string;
  type: SalonInvoiceItemType;
  /**
   * The Service or InventoryItem this line was rung up from. Recorded so back-bar
   * consumption can be counted per item long after the sale (see
   * lib/inventory-usage.ts) without matching on `description`, which is a free
   * text copy that drifts the moment a service is renamed. Absent on invoices
   * written before this field existed, and on hand-typed lines.
   */
  sourceId?: string;
  /**
   * Marks this line as sold on top of what the client originally came in for.
   *
   * Set automatically on any line added while editing an existing invoice — the
   * bill was written when the client arrived, so anything appended after that
   * was sold during the visit — and toggleable by hand for the cases that rule
   * misses. Needed because most salons take walk-ins with no booking to compare
   * the bill against, which is the only other way to tell an upsell from the
   * job the client came for.
   */
  upsell?: boolean;
  /**
   * Session packages (lib/clinic.ts). On the line that sells a package: what
   * it bought, snapshotted so later edits to the package don't rewrite it. On a
   * line that uses a session: the package it came out of (`${invoiceId}:${lineId}`).
   */
  packagePurchase?: { serviceId: string; sessions: number; expiresAt?: string };
  /** On the line that sells a membership: the cover it bought (lib/clinic.ts activeMembership). */
  membershipPurchase?: { serviceId: string; discountPercent: number; perks?: string; from: string; until: string; included?: { serviceId: string; perMonth: number }[] };
  /** On a line covered by a membership's included treatments: the membership (`${invoiceId}:${lineId}`). */
  membershipUse?: string;
  packageId?: string;
  /** Clinics: don't send the automatic aftercare messages for this treatment line. */
  noAftercare?: boolean;
  /** Salons: send aftercare messages for this service line (unticked by default at billing). */
  aftercare?: boolean;
  description: string;
  qty: number;
  unitPrice: number;
  total: number;
  /**
   * Who this line is for when one bill covers several related people (a mother
   * and daughter seen together, say). Absent on the main client's own lines,
   * which is every line on an ordinary single-person invoice.
   */
  guestName?: string;
  /** Service lines on a sale with several staff: who did it. Commission follows it (lib/payouts.ts). */
  staffId?: string;
  /**
   * Per-day prices when one line covers the same service on several days of a
   * multi-day booking (qty = number of days). Printed under the description.
   */
  dayBreakdown?: { label: string; amount: number }[];
}

/**
 * Invoice lines split per person, main client first, for invoices that cover
 * several related people. A single-person invoice comes back as one group with
 * no name, which renderers print as a plain list.
 */
export function invoiceItemsByPerson(invoice: Pick<SalonInvoice, "items" | "clientName">): { name: string | null; items: SalonInvoiceItem[] }[] {
  const groups: { name: string | null; items: SalonInvoiceItem[] }[] = [];
  for (const item of invoice.items) {
    const name = item.guestName?.trim() ? item.guestName.trim() : null;
    const existing = groups.find((g) => g.name === name);
    if (existing) existing.items.push(item);
    else groups.push({ name, items: [item] });
  }
  // Nothing to split — an ordinary invoice.
  if (groups.length <= 1 && !groups.some((g) => g.name)) return groups;
  return groups.map((g) => ({ ...g, name: g.name ?? invoice.clientName }));
}

export interface SalonInvoice {
  id: string;
  number: string;           // e.g. "SI-2026-0001"
  appointmentId?: string;   // optional link to an appointment
  clientId?: string;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
  staffName: string;
  /** Who made the sale. Absent on invoices written before this was recorded, where staffName is the only clue. */
  staffId?: string;
  /** Every staff member on the sale when there is more than one, lead (`staffId`) first. `staffName` lists them all. */
  staffIds?: string[];
  items: SalonInvoiceItem[];
  subtotal: number;
  discountAmount: number;   // flat discount in PKR (primary discount + loyalty redemption combined)
  discount2Amount?: number; // flat discount in PKR — separate, additional discount stacked on top of discountAmount
  taxAmount: number;        // 0 for now; ready for future
  total: number;
  paymentMethod: PaymentMethod | "";
  /**
   * Card sales only. The card machine isn't connected to the POS, so the cashier
   * copies these off the machine's slip — they're what lets a day's card sales be
   * matched against each bank's settlement statement.
   */
  cardTerminal?: string;      // which machine took it, e.g. "HBL" (one of CARD_TERMINALS)
  cardApprovalCode?: string;  // approval / auth code printed on the slip
  cardLast4?: string;         // last 4 digits of the customer's card
  date: string;             // YYYY-MM-DD — when the invoice was issued
  paidDate?: string;        // YYYY-MM-DD — when it was actually marked paid; unset while unpaid
  status: SalonInvoiceStatus;
  /**
   * PKR taken up front on a "partial" sale (a 50% advance, typically). Unset on
   * every other status. The balance still owed is `total - advanceAmount`.
   */
  advanceAmount?: number;
  notes?: string;
  createdAt: string;        // ISO timestamp
  /**
   * Money given back on this sale. Each refund is also an expense (category
   * "refunds", expenseId) so cash flow and profit fall by it everywhere without
   * changing what the sale itself was. `lineIds` lists package/membership lines
   * the refund cancels (lib/clinic-core.ts).
   */
  refunds?: InvoiceRefund[];
  source?: "pos" | "manual";
  /** Which salon section this sale belongs to (e.g. "Men's", "Women's"). Free text, cosmetic only. */
  section?: string;
  /**
   * A "Pay Later / Credit" sale made at the POS. It brings in no revenue itself; the money
   * counts when it is paid, on its own receipt (balanceInvoiceOf) dated the day it was paid.
   * Older unpaid invoices don't have this and keep counting as before.
   */
  creditSale?: boolean;
  /** On a receipt that paid toward a credit sale: the credit invoice's number, for the wording. */
  creditParentNumber?: string;
  /** On that receipt: what was still owed on the credit invoice right after this payment. */
  creditRemaining?: number;
  /** On a credit invoice whose total was edited: the total before the latest edit (so the customer is told what was added). */
  creditPreviousTotal?: number;
  /** Set on a separate receipt created for the balance of an advance invoice. */
  balanceInvoiceOf?: string;
  /** Derived on read: the separate receipt that collected this advance invoice's balance (see getSalonInvoices). */
  balanceInvoiceId?: string;
  /** Fiscal invoice number FBR issued for this sale; printed with its QR code. */
  fbrInvoiceNumber?: string;
  /** Why the last FBR report failed; cleared once it goes through. */
  fbrError?: string;
  /** The Re.1 FBR POS fee, already included in `total`. */
  fbrFee?: number;
  /** How many times an edited bill has been re-filed with FBR (see fbrUsin in lib/fbr.ts). */
  fbrRevision?: number;
}

async function postToFbr(invoice: SalonInvoice, creditNote = false): Promise<{ ok: boolean; fbrInvoiceNumber?: string; error?: string }> {
  try {
    const res = await fetch("/api/fbr/invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoice, creditNote }),
    });
    const data = await res.json() as { ok: boolean; fbrInvoiceNumber?: string; error?: string };
    return data.ok && data.fbrInvoiceNumber ? data : { ok: false, error: data.error || "FBR report failed" };
  } catch {
    return { ok: false, error: "No internet — couldn't reach FBR." };
  }
}

/** The invoice with the outcome of an FBR filing applied. */
function withFbrResult(invoice: SalonInvoice, result: { ok: boolean; fbrInvoiceNumber?: string; error?: string }): SalonInvoice {
  return result.ok
    ? { ...invoice, fbrInvoiceNumber: result.fbrInvoiceNumber, fbrError: undefined }
    : { ...invoice, fbrInvoiceNumber: undefined, fbrError: result.error };
}

/**
 * Reports the invoice to FBR, saves the result onto it, and returns the
 * updated copy. Never throws — a sale that couldn't reach FBR is kept with
 * fbrError so it can be sent again from its receipt.
 */
export async function reportInvoiceToFbr(invoice: SalonInvoice): Promise<SalonInvoice> {
  const updated = withFbrResult(invoice, await postToFbr(invoice));
  updateSalonInvoice(updated);
  return updated;
}

/**
 * Cancels the invoice's FBR invoice with a credit note — required before a
 * reported bill is deleted or refunded. Returns an error message on failure,
 * in which case the caller must not go ahead.
 */
export async function cancelInvoiceOnFbr(invoice: SalonInvoice): Promise<string | null> {
  if (!invoice.fbrInvoiceNumber) return null;
  const result = await postToFbr(invoice, true);
  return result.ok ? null : result.error || "FBR credit note failed";
}

/**
 * For an edited bill that FBR already has: cancels the old FBR invoice, then
 * files the edited bill as a new one. Returns the copy to save, or an error
 * when the old invoice couldn't be cancelled — the edit must not be saved
 * then, or FBR would be left holding the old amounts. If only the re-filing
 * fails, the edit is kept with fbrError and can be re-sent from its receipt.
 */
export async function reviseInvoiceOnFbr(previous: SalonInvoice, updated: SalonInvoice): Promise<{ invoice: SalonInvoice } | { error: string }> {
  const cancelError = await cancelInvoiceOnFbr(previous);
  if (cancelError) return { error: `FBR wasn't updated, so the edit wasn't saved: ${cancelError}` };
  const next = { ...updated, fbrRevision: (previous.fbrRevision || 0) + 1 };
  return { invoice: withFbrResult(next, await postToFbr(next)) };
}

/** Whether an edit changes anything FBR holds (amounts, lines, payment method). */
export function fbrRelevantChange(a: SalonInvoice, b: SalonInvoice): boolean {
  const key = (i: SalonInvoice) => JSON.stringify([i.total, i.taxAmount, i.paymentMethod, i.items.map((x) => [x.description, x.qty, x.total])]);
  return key(a) !== key(b);
}

export interface InvoiceRefund {
  id: string;
  amount: number;
  method: string;
  reason?: string;
  /** ISO time. */
  at: string;
  lineIds?: string[];
  expenseId?: string;
  by?: string;
}

export const refundedTotal = (inv: Pick<SalonInvoice, "refunds">) => (inv.refunds ?? []).reduce((s, r) => s + r.amount, 0);

// revenueAmount / revenueDate / linkBalanceReceipts live in ./invoice-revenue (shared with server reports).
export { revenueAmount, revenueDate, linkBalanceReceipts } from "./invoice-revenue";

/** Still owed on a partial sale; 0 for anything else. */
export function balanceDue(inv: Pick<SalonInvoice, "status" | "total" | "advanceAmount">): number {
  return inv.status === "partial" ? Math.max(0, inv.total - (inv.advanceAmount ?? 0)) : 0;
}

/** What fraction of the total the advance is, as a whole number percent (e.g. 50); 0 when there's no advance or no total to divide by. */
export function advancePercent(inv: Pick<SalonInvoice, "total" | "advanceAmount">): number {
  const total = inv.total || 0;
  const advance = inv.advanceAmount ?? 0;
  return total > 0 && advance > 0 ? Math.round((advance / total) * 100) : 0;
}

/** The card machines the salon has. Card sales record which one took the payment. */
export const CARD_TERMINALS = ["Meezan Bank", "Bank Alfalah", "HBL", "UBL", "Keenu"] as const;

/** "Card · HBL" for a card sale with a known machine, otherwise just the method's own label. */
export function paymentMethodLabel(inv: Pick<SalonInvoice, "paymentMethod" | "cardTerminal">, labels: Record<string, string>): string {
  const base = labels[inv.paymentMethod] ?? inv.paymentMethod;
  return inv.paymentMethod === "card" && inv.cardTerminal ? `${base} · ${inv.cardTerminal}` : base;
}

/**
 * The time the invoice was created, e.g. "3:45 pm", in Pakistan time — fixed
 * rather than the viewer's zone because the WhatsApp PDF is built on the server,
 * which runs in UTC. Empty when the creation moment isn't on the invoice's own
 * date (a manual invoice dated after the fact), where the time it was typed in
 * would be misleading.
 */
export function invoiceTimeLabel(inv: Pick<SalonInvoice, "date" | "createdAt">): string {
  const created = new Date(inv.createdAt);
  if (!inv.createdAt || Number.isNaN(created.getTime())) return "";
  const createdDay = created.toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }); // YYYY-MM-DD
  if (createdDay !== inv.date) return "";
  return created.toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Karachi" });
}

/** True for an advance receipt: money taken up front, balance still owed. */
// A credit sale that has been part-paid is "partial" too (so balances and outstanding totals work), but it isn't an advance.
export const isAdvanceInvoice = (inv: Pick<SalonInvoice, "status" | "advanceAmount" | "creditSale">) => inv.status === "partial" && (inv.advanceAmount ?? 0) > 0 && !inv.creditSale;

/** WhatsApp wording for an advance receipt — what was received and what is left, not "thanks for visiting". */
export function advanceThanks(name: string, salonName: string): string {
  return `Hi ${name}, thank you for your advance payment to ${salonName}. We have received it; the remaining balance is due at your visit.`;
}

/** Shown on any invoice carrying an advance, on screen and on the PDF. */
export const ADVANCE_NON_REFUNDABLE_NOTE = "Advance payment is non-refundable.";

/** Printed on every invoice — A4, PDF and thermal receipt. */
export const PAYMENT_NON_REFUNDABLE_NOTE = "Payment is non-refundable and non-adjustable.";

// ─── Storage ──────────────────────────────────────────────────────────────────

const BASE_KEY     = "werzio_salon_invoices";
const BASE_COUNTER = "werzio_salon_invoice_counter";

export function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** "Remaining balance — <services> (<date>)" for the receipt that collects an advance invoice's balance. */
function balanceDescription(parent: Pick<SalonInvoice, "items" | "date">): string {
  return `Remaining balance — ${parent.items.filter((i) => i.type === "service").map((i) => i.description).join(", ") || parent.items.map((i) => i.description).join(", ")} (${new Date(`${parent.date}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })})`;
}

export function getSalonInvoices(): SalonInvoice[] {
  if (typeof window === "undefined") return [];
  try {
    const key = locationUserKey(BASE_KEY);
    const parsed = JSON.parse(cacheGet(key) || "[]") as SalonInvoice[];
    let migrated = false;
    const invoices = parsed.map((invoice) => {
      if (invoice.source !== "pos" || !invoice.createdAt) return invoice;
      const createdAt = new Date(invoice.createdAt);
      if (Number.isNaN(createdAt.getTime())) return invoice;
      const utcDate = invoice.createdAt.slice(0, 10);
      const localDate = localDateKey(createdAt);
      if (invoice.date !== utcDate || invoice.date === localDate) return invoice;
      migrated = true;
      return { ...invoice, date: localDate };
    });
    if (migrated) {
      persistEntity("salon_invoices", invoices);
    }
    // Advance invoices whose balance was collected on its own receipt are linked here
    // (see invoice-revenue.ts), and receipts made before the wording changed are rewritten.
    const linked = linkBalanceReceipts(invoices);
    if (linked === invoices) return invoices;
    const byId = new Map(linked.map((i) => [i.id, i]));
    return linked.map((i) => {
      const parent = i.balanceInvoiceOf ? byId.get(i.balanceInvoiceOf) : undefined;
      return parent && i.items.some((l) => l.description.startsWith("Remaining balance for "))
        ? { ...i, items: i.items.map((l) => (l.description.startsWith("Remaining balance for ") ? { ...l, description: balanceDescription(parent) } : l)) }
        : i;
    });
  } catch {
    return [];
  }
}

/**
 * Saves locally (always) and returns the Turso write's outcome so a caller
 * that needs to know whether the save actually reached the shared database
 * (POS checkout) can await it. Callers that don't care can call this without
 * awaiting — same fire-and-forget behavior as before.
 */
export function saveSalonInvoices(list: SalonInvoice[]): Promise<boolean> {
  if (typeof window !== "undefined") {
    return persistEntity("salon_invoices", list);
  }
  return Promise.resolve(false);
}

function nextInvoiceNumber(): string {
  if (typeof window === "undefined") return "SI-0001";
  const counterKey = locationUserKey(BASE_COUNTER);
  const n = parseInt(localStorage.getItem(counterKey) || "0", 10) + 1;
  localStorage.setItem(counterKey, String(n));
  const year = new Date().getFullYear();
  return `SI-${year}-${String(n).padStart(4, "0")}`;
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

/**
 * Creates the invoice and awaits the Turso write, reporting whether it
 * actually landed — checkout can then warn the cashier on failure instead of
 * silently leaving the sale invisible on every device but the one that rang
 * it up (the previous fire-and-forget save could fail with nothing but a
 * console warning, which is how invoices went missing from the shared DB
 * while their WhatsApp receipts still sent).
 */
export async function createSalonInvoice(
  draft: Omit<SalonInvoice, "id" | "number" | "createdAt">
): Promise<{ invoice: SalonInvoice; dbSaved: boolean }> {
  const invoice: SalonInvoice = {
    ...draft,
    id: crypto.randomUUID(),
    number: nextInvoiceNumber(),
    createdAt: new Date().toISOString(),
  };
  const list = [invoice, ...getSalonInvoices()];
  const dbSaved = await saveSalonInvoices(list);
  return { invoice, dbSaved };
}

/**
 * Creates a separate paid receipt for the outstanding balance on an advance
 * invoice. The parent sale remains the source of revenue; this receipt is
 * linked to it and therefore excluded from revenue totals to avoid double
 * counting the same payment.
 */
export async function createBalancePaymentInvoice(
  parent: SalonInvoice,
  paymentMethod: PaymentMethod,
  paidDate = localDateKey(),
): Promise<{ invoice: SalonInvoice; dbSaved: boolean; alreadyExists: boolean }> {
  // A credit sale can be paid in several parts — each part is its own dated receipt.
  if (parent.creditSale) {
    const { invoice, dbSaved } = await payCreditInvoice(parent, paymentMethod, paidDate, balanceOwed(parent));
    return { invoice, dbSaved, alreadyExists: false };
  }
  const balance = balanceDue(parent);
  const existing = getSalonInvoices().find((inv) => inv.balanceInvoiceOf === parent.id);
  if (existing) return { invoice: existing, dbSaved: true, alreadyExists: true };

  const item: SalonInvoiceItem = {
    id: crypto.randomUUID(),
    type: "service",
    description: balanceDescription(parent),
    qty: 1,
    unitPrice: balance,
    total: balance,
  };
  return createSalonInvoice({
    appointmentId: parent.appointmentId,
    clientId: parent.clientId,
    clientName: parent.clientName,
    clientPhone: parent.clientPhone,
    clientEmail: parent.clientEmail,
    staffName: parent.staffName,
    staffId: parent.staffId,
    staffIds: parent.staffIds,
    section: parent.section,
    items: [item],
    subtotal: balance,
    discountAmount: 0,
    taxAmount: 0,
    total: balance,
    paymentMethod,
    date: paidDate,
    paidDate,
    status: "paid",
    balanceInvoiceOf: parent.id,
    notes: `Balance payment receipt for advance invoice ${parent.number}. Advance received: PKR ${(parent.advanceAmount ?? 0).toLocaleString("en-PK")}.`,
    source: "pos",
  }).then(({ invoice, dbSaved }) => ({ invoice, dbSaved, alreadyExists: false }));
}

/** What's still owed on a Pay Later sale: unpaid in full, or part-paid (advanceAmount holds what has come in so far). */
export function balanceOwed(inv: Pick<SalonInvoice, "status" | "total" | "advanceAmount">): number {
  return inv.status === "paid" ? 0 : Math.max(0, inv.total - (inv.advanceAmount ?? 0));
}

/**
 * Recomputes a Pay Later sale from the payment receipts in `list`: unpaid until something
 * is paid, part-paid in between, paid once the receipts cover the total. The receipts are
 * the single source of truth, so adding or deleting one always leaves the sale consistent.
 */
function settleCreditParent(list: SalonInvoice[], parentId: string): SalonInvoice[] {
  const parent = list.find((i) => i.id === parentId);
  if (!parent?.creditSale) return list;
  const receipts = list.filter((i) => i.balanceInvoiceOf === parentId);
  const paid = receipts.reduce((sum, r) => sum + r.total, 0);
  const latest = [...receipts].sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt)).pop();
  const settled = paid >= parent.total;
  const next: SalonInvoice = {
    ...parent,
    status: settled ? "paid" : paid > 0 ? "partial" : "unpaid",
    advanceAmount: !settled && paid > 0 ? paid : undefined,
    paymentMethod: settled ? latest?.paymentMethod ?? "" : "",
    paidDate: settled ? latest?.paidDate ?? latest?.date : undefined,
  };
  return list.map((i) => (i.id === parentId ? next : i));
}

/**
 * Records a payment (all or part) toward a Pay Later sale: a paid receipt dated `paidDate`,
 * so the money counts in revenue on the day it came in, and the sale's balance goes down.
 */
export async function payCreditInvoice(
  parent: SalonInvoice,
  paymentMethod: PaymentMethod,
  paidDate: string,
  amount: number,
): Promise<{ invoice: SalonInvoice; dbSaved: boolean; remaining: number }> {
  const owed = balanceOwed(parent);
  const pay = Math.min(Math.max(0, amount), owed);
  const remaining = owed - pay;
  const receipt: SalonInvoice = {
    id: crypto.randomUUID(),
    number: nextInvoiceNumber(),
    createdAt: new Date().toISOString(),
    appointmentId: parent.appointmentId,
    clientId: parent.clientId,
    clientName: parent.clientName,
    clientPhone: parent.clientPhone,
    clientEmail: parent.clientEmail,
    staffName: parent.staffName,
    staffId: parent.staffId,
    staffIds: parent.staffIds,
    section: parent.section,
    items: [{
      id: crypto.randomUUID(), type: "service",
      description: `Payment for credit invoice ${parent.number} — ${parent.items.map((i) => i.description).join(", ")}`,
      qty: 1, unitPrice: pay, total: pay,
    }],
    subtotal: pay, discountAmount: 0, taxAmount: 0, total: pay,
    paymentMethod, date: paidDate, paidDate, status: "paid",
    balanceInvoiceOf: parent.id,
    creditParentNumber: parent.number,
    creditRemaining: remaining,
    notes: `Payment of PKR ${pay.toLocaleString("en-PK")} for credit invoice ${parent.number} (total PKR ${parent.total.toLocaleString("en-PK")}). Remaining: PKR ${remaining.toLocaleString("en-PK")}.`,
    source: "pos",
  };
  const list = settleCreditParent([receipt, ...getSalonInvoices()], parent.id);
  const dbSaved = await saveSalonInvoices(list);
  return { invoice: receipt, dbSaved, remaining };
}

export function updateSalonInvoice(updated: SalonInvoice): void {
  let list = getSalonInvoices().map((inv) => (inv.id === updated.id ? updated : inv));
  // Editing a Pay Later sale's total, or one of its payment receipts, changes what is paid / still owed.
  const creditParentId = updated.creditSale ? updated.id : updated.creditParentNumber ? updated.balanceInvoiceOf : undefined;
  if (creditParentId) list = settleCreditParent(list, creditParentId);
  saveSalonInvoices(list);
}

/**
 * Removing the invoice from the list is not enough on its own to make the
 * delete stick — the queued WhatsApp receipt and other devices' localStorage
 * both merge it back (see lib/deleted-records.ts), which is why deleted
 * invoices used to reappear minutes later. The tombstone is what makes it
 * permanent, so it is recorded first and awaited by callers that care.
 */
export async function deleteSalonInvoice(id: string): Promise<void> {
  const tombstoned = recordDeletions("salon_invoices", [id]);
  const before = getSalonInvoices();
  const creditParentId = before.find((inv) => inv.id === id && inv.creditParentNumber)?.balanceInvoiceOf;
  let remainingList = before.filter((inv) => inv.id !== id);
  // Deleting a payment receipt puts that amount back on its Pay Later sale.
  if (creditParentId) remainingList = settleCreditParent(remainingList, creditParentId);
  saveSalonInvoices(remainingList);

  // A deleted invoice may still have a WhatsApp receipt queued from checkout —
  // cancel it so the client isn't sent an "Invoice" message for a sale that no
  // longer exists, and so the salon_invoices GET stops merging the queued copy
  // back into the invoice list.
  const cancelled = typeof window === "undefined"
    ? Promise.resolve()
    : fetch(`/api/whatsapp/queue-pos-receipt?invoiceId=${encodeURIComponent(id)}`, { method: "DELETE" })
        .then(() => undefined)
        .catch((err) => console.error("[salon-invoices] Failed to cancel queued receipt:", err));

  await Promise.all([tombstoned, cancelled]);
}

export function markSalonInvoicePaid(id: string, paymentMethod: PaymentMethod, paidDate?: string): void {
  const list = getSalonInvoices().map((inv) =>
    inv.id === id ? { ...inv, status: "paid" as SalonInvoiceStatus, paymentMethod, paidDate: paidDate || localDateKey() } : inv
  );
  saveSalonInvoices(list);
}

/** Reopens a fully paid invoice as unpaid, for corrections or reversed payments. */
export function markSalonInvoiceUnpaid(id: string): void {
  const list = getSalonInvoices().map((inv) =>
    inv.id === id && inv.status === "paid"
      ? { ...inv, status: "unpaid" as SalonInvoiceStatus, paymentMethod: "" as PaymentMethod | "", paidDate: undefined }
      : inv
  );
  saveSalonInvoices(list);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function calcTotals(
  items: SalonInvoiceItem[],
  discountAmount: number,
  taxRate = 0
): { subtotal: number; taxAmount: number; total: number } {
  const subtotal = Math.round(items.reduce((s, i) => s + i.total, 0));
  const discount = Math.min(Math.max(0, Math.round(discountAmount)), subtotal);
  const taxAmount = Math.round((subtotal - discount) * taxRate);
  const total = Math.max(0, Math.round(subtotal - discount + taxAmount));
  return { subtotal, taxAmount, total };
}

export function newBlankItem(): SalonInvoiceItem {
  return {
    id: crypto.randomUUID(),
    type: "service",
    description: "",
    qty: 1,
    unitPrice: 0,
    total: 0,
  };
}
