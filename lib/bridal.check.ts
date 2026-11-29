// Self-check for lib/bridal.ts, lib/seasonal.ts, lib/followup-extras.ts — run: npx tsx lib/bridal.check.ts
import assert from "node:assert/strict";
import { bridalTemplateVars, findBridalDue, holdExpired, releaseExpiredHolds, type BridalSent } from "./bridal";
import { activeOffers, seasonalAudience } from "./seasonal";
import { withFollowupExtras } from "./followup-extras";
import type { Appointment } from "./types";

const appt = (date: string, extra: Partial<Appointment> = {}) => ({
  id: "a1", clientId: "c1", clientName: "Zoya", date, status: "booked", bridal: { venue: "PC", reportingTime: "15:30" }, ...extra,
}) as Appointment;
const steps = (date: string, extra?: Partial<Appointment>, sent?: Map<string, BridalSent>) =>
  findBridalDue([appt(date, extra)], "2026-12-01", sent).map((d) => d.step);
const sentOf = (steps: string[], today = false) => new Map([["a1", { steps: new Set(steps), today }]]);

assert.deepEqual(steps("2026-12-31"), ["skincare-30"]);                         // 30 days out
assert.deepEqual(steps("2027-01-15"), []);                                      // more than 30 days out
assert.deepEqual(steps("2026-12-16", undefined, sentOf(["skincare-30"])), ["skincare-15"]);
assert.deepEqual(steps("2026-12-02"), ["day-before"]);
assert.deepEqual(steps("2026-12-01"), []);                                      // the day itself
assert.deepEqual(steps("2026-12-08", { bridal: { skincareReminders: false } }), []);
assert.deepEqual(steps("2026-12-02", { status: "cancelled" }), []);
assert.deepEqual(steps("2026-12-02", { bridal: undefined }), []);

// Booked 10 days out: every reminder still goes, one a day, with the real days left in the message.
{
  const sent = new Map<string, BridalSent>();
  const log: string[] = [];
  for (let day = 1; day <= 10; day++) {
    const today = `2026-12-${String(day).padStart(2, "0")}`;
    for (const e of sent.values()) e.today = false;
    for (const d of findBridalDue([appt("2026-12-11")], today, sent)) {
      log.push(`${d.step}:${bridalTemplateVars(d, "S").days}`);
      const e = sent.get(d.appt.id) ?? { steps: new Set<string>(), today: false };
      e.steps.add(d.step); e.today = true; sent.set(d.appt.id, e);
      // a second hourly run the same day queues nothing more
      assert.equal(findBridalDue([appt("2026-12-11")], today, sent).length, 0);
    }
  }
  assert.deepEqual(log, ["skincare-30:10", "skincare-15:9", "skincare-7:7", "day-before:1"]);
}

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
