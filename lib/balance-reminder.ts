/**
 * Remaining-payment reminder for multi-day bookings (e.g. two days of party
 * styling, then the bridal day). Instead of the balance being left to the last
 * day, the client is asked on the morning the booking starts. Pure targeting
 * lives here; queueing is enqueueBalanceForUser in lib/winback-queue.ts, run by
 * the hourly /api/cron/reminder scan.
 */

import { linkBalanceReceipts, revenueAmount } from "./invoice-revenue";
import type { Appointment } from "./types";
import type { SalonInvoice } from "./salon-invoices";

export const BALANCE_REMINDER_TEMPLATE =
  "Hi {{name}}! Your {{days}}-day booking at {{salon_name}} starts today 💜\nTotal: {{total}}\nPaid: {{paid}}\nRemaining: {{remaining}}\nKindly clear the remaining payment today. Thank you!";

const FREED = new Set(["cancelled", "no-show"]);

export interface BalanceDue {
  groupId: string;
  /** The first (earliest, still active) day — who and when the reminder is for. */
  first: Pick<Appointment, "id" | "clientId" | "clientName" | "date" | "startTime">;
  days: number;
  total: number;
  paid: number;
  remaining: number;
}

type Inv = Pick<SalonInvoice, "id" | "appointmentId" | "status" | "total" | "advanceAmount" | "balanceInvoiceOf" | "balanceInvoiceId" | "creditSale">;

/** Multi-day bookings starting today (YYYY-MM-DD) that still have money owed. */
export function findBalanceDue(appointments: Appointment[], invoices: Inv[], today: string): BalanceDue[] {
  const groups = new Map<string, Appointment[]>();
  for (const a of appointments) {
    if (!a.bookingGroupId || FREED.has(a.status)) continue;
    groups.set(a.bookingGroupId, [...(groups.get(a.bookingGroupId) ?? []), a]);
  }
  const linked = linkBalanceReceipts(invoices as SalonInvoice[]);
  const due: BalanceDue[] = [];
  for (const [groupId, days] of groups) {
    if (days.length < 2) continue;
    const first = [...days].sort((x, y) => (x.date + x.startTime).localeCompare(y.date + y.startTime))[0];
    if (first.date !== today || first.status === "completed") continue;
    const ids = new Set(days.map((d) => d.id));
    const total = days.reduce((s, d) => s + (d.totalAmount || 0), 0);
    // Everything received against any day of this booking: advances, paid days, balance receipts.
    const paid = linked.filter((inv) => inv.appointmentId && ids.has(inv.appointmentId))
      .reduce((s, inv) => s + revenueAmount(inv), 0);
    const remaining = Math.round(total - paid);
    if (remaining > 0) due.push({ groupId, first, days: days.length, total, paid, remaining });
  }
  return due;
}

const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;

export function balanceTemplateVars(d: BalanceDue, salonName: string): Record<string, string> {
  return {
    name: d.first.clientName, salon_name: salonName, days: String(d.days), date: d.first.date,
    total: pkr(d.total), paid: pkr(d.paid), remaining: pkr(d.remaining),
  };
}
