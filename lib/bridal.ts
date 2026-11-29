/**
 * Bridal prep + unpaid holds.
 *
 * A booking with `bridal` details gets WhatsApps before the event: skincare
 * reminders 30, 15 and 7 days out, and the venue + reporting time the day
 * before. Pure targeting lives here; queueing is in lib/winback-queue.ts
 * (enqueueBridalForUser), run by the daily /api/cron/winback scan.
 */

import type { Appointment, BridalPrep } from "./types";

export const BRIDAL_SKINCARE_TEMPLATE =
  "Hi {{name}}! Only {{days}} days to go until your big day 💍 A little prep from {{salon_name}}: drink plenty of water, sleep well, and please don't try any new facial or product now. See you soon!";
export const BRIDAL_DAY_BEFORE_TEMPLATE =
  "Hi {{name}}! Tomorrow is your big day 💍\nVenue: {{venue}}\nReporting time: {{reporting_time}}\nPlease come with clean, moisturised skin and bring your outfit and jewellery. — {{salon_name}}";

/** Skincare milestones (days before the event). */
export const SKINCARE_DAYS = [30, 15, 7];
const DAY_MS = 24 * 60 * 60 * 1000;
const DONE = new Set(["completed", "cancelled", "no-show"]);

export interface BridalDue {
  appt: Pick<Appointment, "id" | "clientId" | "clientName" | "date" | "bridal">;
  /** "skincare-30" | "skincare-15" | "skincare-7" | "day-before" — also the queue row suffix, so each goes once. */
  step: string;
  daysLeft: number;
}

/** What has already been queued for one booking: its steps, and whether anything went today. */
export interface BridalSent { steps: Set<string>; today: boolean }

export function daysBetween(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

/**
 * The bridal prep message due now (YYYY-MM-DD) for each booking — at most one
 * per booking per day. A booking made late (say 10 days out) catches up on the
 * skincare reminders it missed, one a day, in order; the day-before message
 * always wins its own day. Multi-day bookings count from their first day.
 */
export function findBridalDue(appointments: Appointment[], today: string, sent: Map<string, BridalSent> = new Map()): BridalDue[] {
  const due: BridalDue[] = [];
  for (const appt of appointments) {
    if (!appt.bridal || DONE.has(appt.status) || (appt.dayNumber ?? 1) > 1) continue;
    const done = sent.get(appt.id);
    if (done?.today) continue;
    const daysLeft = daysBetween(today, appt.date);
    if (daysLeft < 1) continue;
    if (daysLeft === 1) {
      if (!done?.steps.has("day-before")) due.push({ appt, step: "day-before", daysLeft });
      continue;
    }
    if (appt.bridal.skincareReminders === false) continue;
    const m = SKINCARE_DAYS.find((d) => daysLeft <= d && !done?.steps.has(`skincare-${d}`));
    if (m) due.push({ appt, step: `skincare-${m}`, daysLeft });
  }
  return due;
}

const to12h = (t?: string) => {
  if (!t) return "—";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m ?? 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

export function bridalTemplateVars(d: BridalDue, salonName: string): Record<string, string> {
  return {
    name: d.appt.clientName, salon_name: salonName, days: String(d.daysLeft), date: d.appt.date,
    venue: d.appt.bridal?.venue || "—", reporting_time: to12h(d.appt.bridal?.reportingTime),
    outfit: d.appt.bridal?.outfit || "", jewelry: d.appt.bridal?.jewelry || "",
  };
}

/** The prep checklist as shown on the booking: what's done, what's still missing. */
export function bridalChecklist(b: BridalPrep | undefined): { label: string; done: boolean; detail?: string }[] {
  if (!b) return [];
  return [
    { label: "Skincare reminders", done: b.skincareReminders !== false, detail: b.skincareReminders === false ? "Off" : "WhatsApp 30, 15 and 7 days before" },
    { label: "Trial session", done: !!b.trialDate, detail: b.trialDate },
    { label: "Outfit + jewellery details", done: !!(b.outfit || b.jewelry), detail: [b.outfit, b.jewelry].filter(Boolean).join(" · ") || undefined },
    { label: "Venue + reporting time", done: !!(b.venue && b.reportingTime), detail: b.venue || b.reportingTime ? `${b.venue || "—"} · ${to12h(b.reportingTime)} (WhatsApp the day before)` : undefined },
  ];
}


// ── Unpaid holds ────────────────────────────────────────────────────────────

export const DEFAULT_HOLD_HOURS = 48;

/** True once an unpaid hold has run out — the slot is free again. */
export function holdExpired(a: Pick<Appointment, "holdUntil" | "status">, nowMs = Date.now()): boolean {
  if (!a.holdUntil || DONE.has(a.status)) return false;
  const until = Date.parse(a.holdUntil);
  return Number.isFinite(until) && until <= nowMs;
}

/** Cancels every booking whose unpaid hold has run out. Returns null when nothing changed. */
export function releaseExpiredHolds<A extends Appointment>(appts: A[], nowMs = Date.now()): A[] | null {
  if (!appts.some((a) => holdExpired(a, nowMs))) return null;
  return appts.map((a) => holdExpired(a, nowMs)
    ? { ...a, status: "cancelled" as const, holdUntil: undefined, notes: [a.notes, "Hold expired — no advance received"].filter(Boolean).join("\n") }
    : a);
}
