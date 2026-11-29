// Self-check for lib/bridal.ts, lib/seasonal.ts, lib/followup-extras.ts — run: npx tsx lib/bridal.check.ts
import assert from "node:assert/strict";
import { findBridalDue, holdExpired, releaseExpiredHolds } from "./bridal";
import { activeOffers, seasonalAudience } from "./seasonal";
import { withFollowupExtras } from "./followup-extras";
import type { Appointment } from "./types";

const appt = (date: string, extra: Partial<Appointment> = {}) => ({
  id: "a1", clientId: "c1", clientName: "Zoya", date, status: "booked", bridal: { venue: "PC", reportingTime: "15:30" }, ...extra,
}) as Appointment;
const steps = (date: string, extra?: Partial<Appointment>) => findBridalDue([appt(date, extra)], "2026-12-01").map((d) => d.step);

assert.deepEqual(steps("2026-12-31"), ["skincare-30"]);      // 30 days out
assert.deepEqual(steps("2026-12-29"), ["skincare-30"]);      // missed 2 days → still catches up
assert.deepEqual(steps("2026-12-28"), []);                   // 27 days: too late for 30, too early for 15
assert.deepEqual(steps("2026-12-16"), ["skincare-15"]);
assert.deepEqual(steps("2026-12-08"), ["skincare-7"]);
assert.deepEqual(steps("2026-12-02"), ["day-before"]);
assert.deepEqual(steps("2026-12-08", { bridal: { skincareReminders: false } }), []);
assert.deepEqual(steps("2026-12-02", { status: "cancelled" }), []);
assert.deepEqual(steps("2026-12-02", { bridal: undefined }), []);

const now = Date.parse("2026-12-01T12:00:00Z");
assert.equal(holdExpired({ status: "booked", holdUntil: "2026-12-01T11:00:00Z" }, now), true);
assert.equal(holdExpired({ status: "booked", holdUntil: "2026-12-01T13:00:00Z" }, now), false);
assert.equal(holdExpired({ status: "booked" }, now), false);
const released = releaseExpiredHolds([appt("2026-12-10", { holdUntil: "2026-12-01T11:00:00Z" })], now)!;
assert.equal(released[0].status, "cancelled"); assert.equal(released[0].holdUntil, undefined);
assert.equal(releaseExpiredHolds([appt("2026-12-10")], now), null);

const offer = { id: "eid", name: "Eid", message: "Eid offer!", start: "2026-12-01", end: "2026-12-10", enabled: true, category: "bridal" };
assert.equal(activeOffers([offer], "2026-12-11").length, 0);
assert.equal(activeOffers([offer], "2026-12-05").length, 1);
const clients = [{ id: "c1", name: "A", phone: "0300" }, { id: "c2", name: "B", phone: "0301" }, { id: "c3", name: "C" }];
const services = [{ id: "s1", category: "bridal" }, { id: "s2", category: "hair" }];
assert.deepEqual(seasonalAudience(offer, clients, services, [{ clientId: "c1", status: "completed", serviceIds: ["s1"] }], [{ clientId: "c2", items: [{ type: "service", sourceId: "s2" }] }]).map((c) => c.id), ["c1"]);
assert.equal(seasonalAudience({ ...offer, category: "" }, clients, services, [], []).length, 2);

const settings = { salon: { googleReviewUrl: "https://g.page/r/x" }, loyalty: { enabled: true, referralCredit: 500 } };
const t = withFollowupExtras("Thanks!", "Thanks!", settings);
assert.ok(t.includes("https://g.page/r/x") && t.includes("Rs. 500"));
assert.equal(withFollowupExtras("Thanks! https://g.page/r/x", "Thanks! {{review_link}}", { salon: settings.salon }), "Thanks! https://g.page/r/x");
assert.equal(withFollowupExtras("Thanks!", "Thanks!", {}), "Thanks!");
console.log("bridal/seasonal/followup checks passed");
