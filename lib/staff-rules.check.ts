// Self-check for fines + after-hours pay — run: npx tsx lib/staff-rules.check.ts
import assert from "node:assert/strict";
import { DEFAULT_STAFF_RULES, finesInPeriod, resolveStaffRules } from "./staff-rules";
import { afterHoursPay, afterHoursWork } from "./payouts";
import type { Appointment, Service } from "./types";
import type { SalonInvoice } from "./salon-invoices";

// Fines: only those dated inside the period.
const fines = [
  { id: "1", date: "2026-11-05", amount: 100, reason: "Mobile phone" },
  { id: "2", date: "2026-11-20", amount: 200, reason: "Client complaint" },
  { id: "3", date: "2026-12-01", amount: 100, reason: "Wastage" },
];
assert.deepEqual(finesInPeriod(fines, "2026-11-01", "2026-11-30").map((f) => f.id), ["1", "2"]);
assert.equal(finesInPeriod(undefined, "2026-11-01", "2026-11-30").length, 0);

// Rules: defaults fill in, saved values win.
assert.equal(resolveStaffRules(undefined).fineReasons.length, DEFAULT_STAFF_RULES.fineReasons.length);
assert.equal(resolveStaffRules({ afterHours: { enabled: true } } as never).afterHours.after, "21:00");

// After hours (Asia/Karachi = UTC+5): Sana's 3,000 booking finished 9:40 PM counts; her 2,000 one at 8 PM doesn't.
const staff = { id: "sana", name: "Sana" };
const services: Service[] = [];
const appt = (id: string, completedAt: string, total: number, endTime = "21:00") => ({
  id, clientId: "c", clientName: "C", staffId: "sana", staffName: "Sana", serviceIds: [], serviceNames: [],
  date: "2026-11-20", startTime: "19:00", endTime, status: "completed", totalAmount: total, source: "manual", completedAt,
}) as Appointment;
const appts = [appt("late", "2026-11-20T16:40:00Z", 3000), appt("early", "2026-11-20T15:00:00Z", 2000)];
// Walk-in rung up 9:30 PM by Sana → counts; one by someone else → doesn't.
const inv = (id: string, createdAt: string, staffId: string, total: number) =>
  ({ id, date: "2026-11-20", createdAt, staffId, total, status: "paid", items: [] }) as unknown as SalonInvoice;
const invoices = [inv("w1", "2026-11-20T16:30:00Z", "sana", 1500), inv("w2", "2026-11-20T16:30:00Z", "other", 9000)];

const work = afterHoursWork(staff, appts, services, invoices, "2026-11-01", "2026-11-30", "21:00");
assert.deepEqual(work, { count: 2, value: 4500 });
assert.equal(afterHoursPay(work, { enabled: true, after: "21:00", mode: "percent", value: 10 }), 450);
assert.equal(afterHoursPay(work, { enabled: true, after: "21:00", mode: "fixed", value: 300 }), 600);
assert.equal(afterHoursPay(work, { enabled: true, after: "21:00", mode: "fixed", value: 1000, fixedAllocation: "shared" }, 2), 500);
assert.equal(afterHoursPay(work, { enabled: true, after: "21:00", mode: "fixed", value: 1000, fixedAllocation: "shared" }, 1), 1000);
assert.equal(afterHoursPay(work, { enabled: false, after: "21:00", mode: "fixed", value: 300 }), 0);
// Marked done the next morning → falls back to the booked end time (9 PM, not after) → not counted.
assert.equal(afterHoursWork(staff, [appt("next", "2026-11-21T06:00:00Z", 3000)], services, [], "2026-11-01", "2026-11-30", "21:00").count, 0);
console.log("staff rules checks passed");
