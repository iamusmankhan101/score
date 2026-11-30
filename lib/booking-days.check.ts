// Self-check for lib/booking-days.ts — run: npx tsx lib/booking-days.check.ts
import assert from "node:assert/strict";
import { bookingDays, notFirstDay, notLastDay, withSchedule } from "./booking-days";

const d = (id: string, date: string, status = "booked", serviceNames = ["Styling"]) => ({ id, date, startTime: "14:00", status, bookingGroupId: "g", serviceNames });
const all = [d("d3", "2026-12-02", "booked", ["Bridal makeup"]), d("d1", "2026-11-30"), d("d2", "2026-12-01")];

assert.deepEqual(bookingDays(all[0], all).map((x) => x.id), ["d1", "d2", "d3"]);
// confirmation + reminder only from day 1; thank-you only from the last day
assert.deepEqual(all.filter((a) => !notFirstDay(a, all)).map((a) => a.id), ["d1"]);
assert.deepEqual(all.filter((a) => !notLastDay(a, all)).map((a) => a.id), ["d3"]);
// last day cancelled → day 2 becomes the last; day 1 cancelled → day 2 becomes the first
const lastCancelled = [all[1], all[2], { ...all[0], status: "cancelled" }];
assert.deepEqual(lastCancelled.filter((a) => a.status !== "cancelled" && !notLastDay(a, lastCancelled)).map((a) => a.id), ["d2"]);
const firstCancelled = [{ ...all[1], status: "cancelled" }, all[2], all[0]];
assert.deepEqual(firstCancelled.filter((a) => a.status !== "cancelled" && !notFirstDay(a, firstCancelled)).map((a) => a.id), ["d2"]);
// single-day booking: is its own first and last
const single = { id: "s", date: "2026-11-30", startTime: "10:00", status: "booked" };
assert.equal(notFirstDay(single, [single]), false); assert.equal(notLastDay(single, [single]), false);

const text = withSchedule("Confirmed!", bookingDays(all[0], all));
assert.equal(text, "Confirmed!\n\nYour booking days:\n• Mon 30 Nov, 2:00 PM — Styling\n• Tue 1 Dec, 2:00 PM — Styling\n• Wed 2 Dec, 2:00 PM — Bridal makeup");
assert.equal(withSchedule("Confirmed!", [single]), "Confirmed!");
console.log("booking-days checks passed");
