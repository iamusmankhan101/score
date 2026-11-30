// Self-check for lib/balance-reminder.ts — run: npx tsx lib/balance-reminder.check.ts
import assert from "node:assert/strict";
import { balanceTemplateVars, findBalanceDue } from "./balance-reminder";
import type { Appointment } from "./types";

const day = (id: string, date: string, amount: number, extra: Partial<Appointment> = {}) => ({
  id, clientId: "c1", clientName: "Zoya", date, startTime: "14:00", status: "booked", totalAmount: amount, bookingGroupId: "g1", ...extra,
}) as Appointment;
// Styling 30 Nov (1 person), styling 1 Dec (2 people), bridal 2 Dec.
const booking = [day("d1", "2026-11-30", 10000), day("d2", "2026-12-01", 20000), day("d3", "2026-12-02", 55000)];

// Only the styling was paid (an advance of 30,000 against the booking) → 55,000 still owed, asked on day 1.
const adv = { id: "i1", appointmentId: "d1", status: "partial" as const, total: 85000, advanceAmount: 30000 };
const [d] = findBalanceDue(booking, [adv], "2026-11-30");
assert.equal(d.remaining, 55000); assert.equal(d.paid, 30000); assert.equal(d.days, 3); assert.equal(d.first.id, "d1");
assert.equal(balanceTemplateVars(d, "S").remaining, "PKR 55,000");

// Not on the other days.
assert.equal(findBalanceDue(booking, [adv], "2026-12-01").length, 0);
assert.equal(findBalanceDue(booking, [adv], "2026-12-02").length, 0);
// Fully paid (advance + its balance receipt) → nothing.
assert.equal(findBalanceDue(booking, [{ ...adv, status: "paid" }, { id: "r1", appointmentId: "d1", status: "paid", total: 55000, balanceInvoiceOf: "i1" }], "2026-11-30").length, 0);
// Nothing paid at all → no message, even for a multi-day booking.
assert.equal(findBalanceDue(booking, [], "2026-11-30").length, 0);
// Payments on other days of the same booking count too.
assert.equal(findBalanceDue(booking, [{ id: "i2", appointmentId: "d2", status: "paid", total: 20000 }], "2026-11-30")[0].remaining, 65000);
// Day 1 cancelled → the booking now starts on day 2, asked then.
assert.equal(findBalanceDue([{ ...booking[0], status: "cancelled" }, booking[1], booking[2]], [{ ...adv, appointmentId: "d2" }], "2026-12-01")[0].remaining, 45000);
// One-day booking, nothing paid yet → a normal visit, no message.
const one = day("x", "2026-11-30", 5000, { bookingGroupId: undefined });
assert.equal(findBalanceDue([one], [], "2026-11-30").length, 0);
// One-day booking with an advance → remaining asked that morning, once (row id = the appointment).
const [o] = findBalanceDue([one], [{ id: "a", appointmentId: "x", status: "partial", total: 5000, advanceAmount: 2000 }], "2026-11-30");
assert.equal(o.remaining, 3000); assert.equal(o.groupId, "x"); assert.equal(o.days, 1);
// One-day booking already paid in full → nothing.
assert.equal(findBalanceDue([one], [{ id: "a", appointmentId: "x", status: "paid", total: 5000 }], "2026-11-30").length, 0);
console.log("balance reminder checks passed");
