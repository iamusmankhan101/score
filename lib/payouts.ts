import { appointmentStaffIds } from "@/lib/appointment-staff";
import { locationUserKey } from "./locations";
import { persistEntity } from "./turso-sync";
import type { Appointment, Service, StaffPayType } from "./types";
import type { SalonInvoice } from "./salon-invoices";
import type { StaffRef } from "./upsell";
import type { StaffRules } from "./staff-rules";

export type PayoutStatus = "pending" | "paid";

/** Days a per-day worker is paid for: present, late (unless counted as absent), half-days at half, and paid leave. */
export function daysPaidFor(a: { present: number; late: number; latesAsAbsent: number; halfDay: number; paidLeave: number }): number {
  return a.present + Math.max(0, a.late - a.latesAsAbsent) + a.halfDay * 0.5 + a.paidLeave;
}

export interface Payout {
  id: string;
  staffId: string;
  staffName: string;
  periodStart: string;   // YYYY-MM-DD
  periodEnd: string;     // YYYY-MM-DD
  payType: StaffPayType;
  /** Revenue the staff member generated in the period (commission basis; informational for salary). */
  revenueGenerated: number;
  /** Commission % snapshot at the time this payout was processed (commission only). */
  commissionRate?: number;
  /** Per-day rate snapshot (payType "daily" only). */
  dailyRate?: number;
  /** Days paid at that rate (payType "daily" only). */
  daysWorked?: number;
  /** Fixed fuel allowance snapshot, paid in full and not reduced by attendance. */
  fuelAllowance?: number;
  /** Computed pay before adjustments — commission/basic salary/fuel allowance plus any upsell incentive. */
  baseAmount: number;
  /** Number of weekly-off days worked and used to offset attendance absences. */
  weeklyOffAttendanceAdjustments?: number;
  /** Dates on which those weekly-off days were worked. */
  weeklyOffWorkedDates?: string[];
  /** Value of services sold beyond what clients booked, in the period. */
  upsellValue?: number;
  /** Upsell incentive % snapshot at the time this payout was processed. */
  upsellRate?: number;
  /** upsellValue × upsellRate, already included in baseAmount. */
  upsellAmount?: number;
  /** Fines dated in the period (lib/staff-rules.ts), copied for the slip; finesTotal is taken off. */
  fines?: { date: string; amount: number; reason: string; note?: string }[];
  finesTotal?: number;
  /** Client services finished after duty hours, and the extra pay for them (added on). */
  afterHoursCount?: number;
  afterHoursPay?: number;
  /** Manual bonus (positive) or deduction (negative). */
  adjustment: number;
  adjustmentNote?: string;
  /** baseAmount + afterHoursPay − finesTotal + adjustment. */
  totalAmount: number;
  status: PayoutStatus;
  paymentMethod?: string;
  paidDate?: string;     // YYYY-MM-DD, set when marked paid
  notes?: string;
  createdAt: string;     // ISO timestamp
}

const KEY = "werzio_payouts";

export function getPayouts(): Payout[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(locationUserKey(KEY)) ?? "[]"); } catch { return []; }
}

/**
 * Saves locally (always) and returns the Turso write's outcome so a caller
 * can await it and warn the user instead of payout records staying invisible
 * on every device but the one they were processed on.
 */
export function savePayouts(list: Payout[]): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  return persistEntity("payouts", list);
}

export async function addPayout(data: Omit<Payout, "id" | "createdAt">): Promise<{ payout: Payout; dbSaved: boolean }> {
  const entry: Payout = { ...data, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  const list = getPayouts();
  list.push(entry);
  const dbSaved = await savePayouts(list);
  return { payout: entry, dbSaved };
}

export async function updatePayout(id: string, patch: Partial<Omit<Payout, "id" | "createdAt">>): Promise<boolean> {
  return savePayouts(getPayouts().map((p) => p.id === id ? { ...p, ...patch } : p));
}

export function deletePayout(id: string): void {
  savePayouts(getPayouts().filter((p) => p.id !== id));
}

/** The most recent paid-through date for a staff member, or null if they've never been paid out. */
export function lastPayoutEnd(staffId: string, payouts: Payout[]): string | null {
  const mine = payouts.filter((p) => p.staffId === staffId).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  return mine[0]?.periodEnd ?? null;
}

/**
 * Revenue a staff member is credited with from one appointment. Ordinary services credit the
 * appointment's assigned staff in full; team services (Service.multiStylist) split their
 * price-weighted portion of the appointment total evenly across that service's assigned team,
 * regardless of which one staff was picked when booking.
 */
export function staffRevenueFromAppointment(appt: Appointment, staffId: string, services: Service[]): number {
  const total = appt.totalAmount ?? 0;
  // Weighted by the price charged on this booking when it was priced by hand,
  // otherwise by the catalog price.
  // Guests billed on the same appointment are part of the work done, and their
  // money is inside totalAmount, so their services weigh the split too.
  const bookedLines = [
    ...appt.serviceIds.map((id, idx) => ({ id, price: appt.servicePrices?.[idx], doneBy: appt.serviceStaffIds?.[idx] || undefined })),
    ...(appt.guests ?? []).flatMap((g) => g.serviceIds.map((id, idx) => ({ id, price: g.servicePrices?.[idx], doneBy: g.serviceStaffIds?.[idx] || undefined }))),
  ];
  const apptServices = bookedLines
    .map(({ id, price, doneBy }) => {
      const s = services.find((sv) => sv.id === id);
      return s ? { s, price: price ?? s.price ?? 0, doneBy } : null;
    })
    .filter((x): x is { s: Service; price: number; doneBy: string | undefined } => Boolean(x));
  // Ordinary services are shared evenly by everyone booked on the appointment.
  const apptStaff = appointmentStaffIds(appt);
  const ownShare = apptStaff.includes(staffId) ? 1 / apptStaff.length : 0;
  if (apptServices.length === 0) return total * ownShare;

  const priceSum = apptServices.reduce((sum, x) => sum + (x.price || 0), 0);
  return apptServices.reduce((credited, { s, price, doneBy }) => {
    const weight = priceSum > 0 ? (price || 0) / priceSum : 1 / apptServices.length;
    const portion = total * weight;
    if (s.multiStylist && s.assignedStaffIds.length >= 2) {
      return s.assignedStaffIds.includes(staffId) ? credited + portion / s.assignedStaffIds.length : credited;
    }
    // Picked as the one who did it: the whole service is theirs.
    if (doneBy && apptStaff.includes(doneBy)) return doneBy === staffId ? credited + portion : credited;
    return credited + portion * ownShare;
  }, 0);
}

/**
 * Dates wide enough to mean "all time" for the YYYY-MM-DD string comparisons
 * revenueInPeriod does. Cheaper and clearer than a second code path.
 */
/**
 * Whether a walk-in sale belongs to this staff member.
 *
 * Exported so the pages that count sales use the same rule as the one that
 * counts the money — a stylist's sale count and revenue disagreeing is worse
 * than either being slightly off. Invoices written before `staffId` existed
 * carry only a name, so that is matched as a fallback; an invoice naming nobody
 * belongs to nobody rather than to everybody.
 */
export function invoiceBelongsTo(invoice: SalonInvoice, staff: StaffRef): boolean {
  if (invoice.staffIds?.length) return invoice.staffIds.includes(staff.id);
  if (invoice.staffId) return invoice.staffId === staff.id;
  const named = (invoice.staffName ?? "").trim().toLowerCase();
  const mine = (staff.name ?? "").trim().toLowerCase();
  return !!named && !!mine && named === mine;
}

/**
 * This staff member's part of `total`, split by the bill's lines. Service lines
 * marked with who did them go wholly to that person; a team service
 * (Service.multiStylist) is shared by its team; every other line (products,
 * unmarked services) is shared evenly by `team`. Lines are weighted by price,
 * so a bill-level discount or tax lands on each person in proportion.
 */
function lineShare(items: SalonInvoice["items"], total: number, team: string[], staffId: string, services: Service[], onSale: string[] = team): number {
  const itemsSum = items.reduce((sum, i) => sum + (i.total || 0), 0);
  const evenShare = team.includes(staffId) ? 1 / team.length : 0;
  if (itemsSum <= 0) return total * evenShare;
  return items.reduce((sum, i) => {
    const portion = total * (i.total || 0) / itemsSum;
    if (i.staffId && onSale.includes(i.staffId)) return i.staffId === staffId ? sum + portion : sum;
    const s = i.type === "service" ? services.find((sv) => sv.id === i.sourceId) : undefined;
    if (s?.multiStylist && s.assignedStaffIds.length >= 2) {
      return s.assignedStaffIds.includes(staffId) ? sum + portion / s.assignedStaffIds.length : sum;
    }
    return sum + portion * evenShare;
  }, 0);
}

const hasDoneBy = (inv: SalonInvoice) => (inv.items ?? []).some((i) => i.staffId);

/** This staff member's part of a walk-in sale (see lineShare). Old sales with no "done by" split evenly. */
export function walkInShare(invoice: SalonInvoice, staffId: string, services: Service[] = []): number {
  if (invoice.balanceInvoiceOf) return 0;
  const total = invoice.total || 0;
  const team = invoice.staffIds?.length ? invoice.staffIds : invoice.staffId ? [invoice.staffId] : [];
  if (!hasDoneBy(invoice)) return total / (team.length || 1);
  return lineShare(invoice.items ?? [], total, team, staffId, services);
}

/**
 * Splits money taken on one sale between the staff on it, by the same rules as
 * commission (lineShare): "done by" lines go to that person, the rest is shared
 * evenly. For reports that list sales by stylist, so a shared sale is not
 * credited wholly to whoever is named first. `staffName` lists everyone on the
 * sale in `staffIds` order ("Sara, Ali").
 */
export type SplittableSale = Pick<SalonInvoice, "staffName" | "staffId" | "staffIds"> & { items?: { total: number; staffId?: string; type?: string; sourceId?: string }[] };
export function staffSplit(sale: SplittableSale, amount: number, services: Service[] = []): { name: string; amount: number }[] {
  const team = sale.staffIds?.length ? sale.staffIds : sale.staffId ? [sale.staffId] : [];
  if (team.length <= 1) return [{ name: sale.staffName?.trim() || "Unassigned", amount }];
  const names = (sale.staffName ?? "").split(",").map((n) => n.trim());
  const items = (sale.items ?? []) as SalonInvoice["items"];
  const marked = items.some((i) => i.staffId);
  return team.map((id, idx) => ({
    name: names[idx] || id,
    amount: marked ? lineShare(items, amount, team, id, services) : amount / team.length,
  }));
}

/**
 * Checkout bills whose lines say who did what, by appointment id. That bill is
 * what was actually done — guests' services and services added at the counter
 * included — so it splits the appointment's money instead of the services
 * booked. A multi-day booking is billed once for all its days, so every day of
 * it maps to that one bill.
 */
type CheckoutBill = { bill: SalonInvoice; days: Appointment[] };
function checkoutBills(invoices: SalonInvoice[], appointments: Appointment[]): Map<string, CheckoutBill> {
  const byAppt = new Map(invoices
    .filter((inv) => inv.appointmentId && !inv.balanceInvoiceOf && hasDoneBy(inv))
    .map((inv) => [inv.appointmentId!, inv]));
  const out = new Map<string, CheckoutBill>();
  if (byAppt.size === 0) return out;
  const groups = new Map<string, Appointment[]>();
  for (const a of appointments) if (a.bookingGroupId) groups.set(a.bookingGroupId, [...(groups.get(a.bookingGroupId) ?? []), a]);
  for (const a of appointments) {
    const bill = byAppt.get(a.id);
    if (!bill) continue;
    const days = a.bookingGroupId && (groups.get(a.bookingGroupId)?.length ?? 0) > 1 ? groups.get(a.bookingGroupId)! : [a];
    for (const d of days) out.set(d.id, { bill, days });
  }
  return out;
}

const DAY_TAG = /\(Day \d+ · \d{4}-\d{2}-\d{2}\)/;

/**
 * One day's lines of a multi-day bill. Lines are tagged with their day ("… (Day
 * 2 · 2026-11-07)", or a per-day breakdown when one line covers several days);
 * untagged lines were added at the counter and belong to the day the bill was
 * rung up (or the nearest booked day before it).
 */
function dayLines(a: Appointment, { bill, days }: CheckoutBill): SalonInvoice["items"] {
  const sorted = [...days].sort((x, y) => x.date.localeCompare(y.date));
  const billDay = sorted.find((d) => d.date === bill.date) ?? [...sorted].reverse().find((d) => d.date <= bill.date) ?? sorted[sorted.length - 1];
  return (bill.items ?? []).flatMap((i) => {
    const amount = i.dayBreakdown?.length
      ? i.dayBreakdown.filter((d) => d.label.endsWith(a.date)).reduce((sum, d) => sum + d.amount, 0)
      : DAY_TAG.test(i.description) ? (i.description.includes(`· ${a.date})`) ? i.total : 0)
      : billDay.id === a.id ? i.total : 0;
    return amount > 0 ? [{ ...i, total: amount }] : [];
  });
}

function appointmentShare(a: Appointment, staffId: string, services: Service[], bills: Map<string, CheckoutBill>): number {
  const found = bills.get(a.id);
  if (!found) return staffRevenueFromAppointment(a, staffId, services);
  const { bill, days } = found;
  const onSale = [...new Set([...days.flatMap(appointmentStaffIds), ...(bill.staffIds ?? []), ...(bill.staffId ? [bill.staffId] : [])])];
  if (days.length === 1) return lineShare(bill.items ?? [], a.totalAmount ?? 0, appointmentStaffIds(a), staffId, services, onSale);
  // Multi-day: each day earns its own lines' share of what the bill charged.
  const itemsSum = (bill.items ?? []).reduce((sum, i) => sum + (i.total || 0), 0);
  const lines = dayLines(a, found);
  const dayTotal = itemsSum > 0 ? (bill.total || 0) * lines.reduce((sum, i) => sum + i.total, 0) / itemsSum : 0;
  return lineShare(lines, dayTotal, appointmentStaffIds(a), staffId, services, onSale);
}

export const ALL_TIME_START = "0000-01-01";
export const ALL_TIME_END = "9999-12-31";

/**
 * Revenue a staff member generated within [start, end] inclusive.
 *
 * Two sources, because a salon's work reaches the books by two routes and only
 * one of them used to be counted:
 *
 *  - Completed appointments, which carry the sale total once POS has closed
 *    them out. Team-service revenue is split evenly among the assigned stylists.
 *  - Walk-in invoices with no appointment behind them. Counting these is what
 *    makes the figure right for a salon that books nothing and rings everything
 *    up at the counter — previously every stylist in such a salon showed zero
 *    revenue, and so zero commission, however much they had taken.
 *
 * Appointment-linked invoices are deliberately skipped: their money is already
 * counted through the appointment, and adding the invoice as well would pay
 * commission twice on one sale.
 */
export function revenueInPeriod(
  staff: StaffRef,
  appointments: Appointment[],
  services: Service[],
  start: string,
  end: string,
  invoices: SalonInvoice[] = [],
): number {
  const bills = checkoutBills(invoices, appointments);
  const fromAppointments = appointments
    .filter((a) => a.status === "completed" && a.date >= start && a.date <= end)
    .reduce((sum, a) => sum + appointmentShare(a, staff.id, services, bills), 0);

  const fromWalkIns = invoices
    .filter((inv) => !inv.appointmentId && inv.date >= start && inv.date <= end)
    .filter((inv) => invoiceBelongsTo(inv, staff))
    .reduce((sum, inv) => sum + walkInShare(inv, staff.id, services), 0);

  return fromAppointments + fromWalkIns;
}

// ── After-hours pay (lib/staff-rules.ts) ─────────────────────────────────────

/** "HH:MM" of an ISO time in the salon's time zone. */
function localTime(iso: string | undefined, timeZone: string): string | null {
  const ms = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return null;
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);
}

export interface AfterHoursWork { count: number; value: number }

/**
 * Services this stylist finished after `after` within [start, end]: completed
 * bookings (by the time they were actually marked done, else their booked end
 * time) and walk-in sales rung up after it. Same split rules as commission.
 */
export function afterHoursWork(
  staff: StaffRef, appointments: Appointment[], services: Service[], invoices: SalonInvoice[],
  start: string, end: string, after: string, timeZone = "Asia/Karachi",
): AfterHoursWork {
  let count = 0, value = 0;
  const bills = checkoutBills(invoices, appointments);
  for (const a of appointments) {
    if (a.status !== "completed" || a.date < start || a.date > end) continue;
    // When it was actually marked done — unless that was on a later day (closed out
    // the next morning), when the booked end time is the better guess.
    const finishedTime = a.completedAt && localDate(a.completedAt, timeZone) === a.date ? localTime(a.completedAt, timeZone) : a.endTime;
    if (!finishedTime || finishedTime <= after) continue;
    const share = appointmentShare(a, staff.id, services, bills);
    if (share <= 0) continue;
    count++; value += share;
  }
  for (const inv of invoices) {
    if (inv.appointmentId || inv.balanceInvoiceOf || inv.date < start || inv.date > end || !invoiceBelongsTo(inv, staff)) continue;
    const t = localTime(inv.createdAt, timeZone);
    if (!t || t <= after || localDate(inv.createdAt, timeZone) !== inv.date) continue;
    const share = walkInShare(inv, staff.id, services);
    if (share <= 0) continue;
    count++; value += share;
  }
  return { count, value: Math.round(value) };
}

function localDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.parse(iso));
}

/** Extra pay for after-hours work under the salon's rule. */
export function afterHoursPay(work: AfterHoursWork, rule: StaffRules["afterHours"], participatingStaff = 1): number {
  if (!rule.enabled || work.count === 0) return 0;
  if (rule.mode === "percent") return Math.round(work.value * (rule.value || 0) / 100);
  const pool = rule.value || 0;
  return rule.fixedAllocation === "shared"
    ? Math.round(pool / Math.max(1, participatingStaff))
    : Math.round(work.count * pool);
}
