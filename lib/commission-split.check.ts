// Self-check: commission follows who did each service — run: npx tsx lib/commission-split.check.ts
import assert from "node:assert/strict";
import { revenueInPeriod, staffRevenueFromAppointment, staffSplit, walkInShare } from "./payouts";
import type { Appointment, Service } from "./types";
import type { SalonInvoice } from "./salon-invoices";

const svc = (id: string, price: number) => ({ id, name: id, price, assignedStaffIds: [] }) as unknown as Service;
const services = [svc("colour", 8000), svc("blowdry", 2000)];
const appt = (extra: Partial<Appointment>) => ({
  id: "a", clientId: "c", clientName: "C", staffId: "sara", staffName: "Sara", staffIds: ["sara", "ali"],
  serviceIds: ["colour", "blowdry"], serviceNames: [], date: "2026-12-01", startTime: "10:00", endTime: "12:00",
  status: "completed", totalAmount: 10000, source: "manual", ...extra,
}) as Appointment;

// Old bookings with no "done by": split equally, as before.
assert.equal(staffRevenueFromAppointment(appt({}), "sara", services), 5000);
assert.equal(staffRevenueFromAppointment(appt({}), "ali", services), 5000);
// Each gets their own service.
const marked = appt({ serviceStaffIds: ["sara", "ali"] });
assert.equal(staffRevenueFromAppointment(marked, "sara", services), 8000);
assert.equal(staffRevenueFromAppointment(marked, "ali", services), 2000);
// One marked, one left to split.
const half = appt({ serviceStaffIds: ["sara", ""] });
assert.equal(staffRevenueFromAppointment(half, "sara", services), 9000);
assert.equal(staffRevenueFromAppointment(half, "ali", services), 1000);

// Walk-in: services by staff, product shared, 10% discount spread by price.
const inv = {
  id: "i", total: 9900, staffId: "sara", staffIds: ["sara", "ali"],
  items: [
    { id: "1", type: "service", description: "Colour", qty: 1, unitPrice: 8000, total: 8000, staffId: "sara" },
    { id: "2", type: "service", description: "Blow-dry", qty: 1, unitPrice: 2000, total: 2000, staffId: "ali" },
    { id: "3", type: "product", description: "Shampoo", qty: 1, unitPrice: 1000, total: 1000 },
  ],
} as unknown as SalonInvoice;
assert.equal(Math.round(walkInShare(inv, "sara")), 7650); // 7200 + 450
assert.equal(Math.round(walkInShare(inv, "ali")), 2250);  // 1800 + 450
// Old walk-in with no per-line staff: equal split.
assert.equal(walkInShare({ ...inv, items: inv.items.map(({ staffId: _, ...i }) => i) } as SalonInvoice, "ali"), 4950);
// Guest services marked at booking.
const withGuest = appt({ serviceIds: ["colour"], serviceStaffIds: ["sara"], totalAmount: 10000,
  guests: [{ name: "Daughter", serviceIds: ["blowdry"], serviceNames: [], servicePrices: [2000], serviceStaffIds: ["ali"] }] });
assert.equal(staffRevenueFromAppointment(withGuest, "sara", services), 8000);
assert.equal(staffRevenueFromAppointment(withGuest, "ali", services), 2000);

// Checked out at the POS with a service added at the counter: the bill decides.
const booked = appt({ serviceIds: ["colour"], totalAmount: 10000 });
const bill = { ...inv, appointmentId: "a", total: 10000, items: [
  { id: "1", type: "service", sourceId: "colour", description: "Colour", qty: 1, unitPrice: 8000, total: 8000, staffId: "sara" },
  { id: "2", type: "service", sourceId: "blowdry", description: "Blow-dry (added)", qty: 1, unitPrice: 2000, total: 2000, staffId: "ali" },
] } as unknown as SalonInvoice;
const ref = (id: string) => ({ id, name: id });
assert.equal(revenueInPeriod(ref("sara"), [booked], services, "2026-12-01", "2026-12-31", [bill]), 8000);
assert.equal(revenueInPeriod(ref("ali"), [booked], services, "2026-12-01", "2026-12-31", [bill]), 2000);
// Same bill with no "done by": the old booking-based equal split.
const plainBill = { ...bill, items: bill.items.map(({ staffId: _, ...i }) => i) } as SalonInvoice;
assert.equal(revenueInPeriod(ref("ali"), [booked], services, "2026-12-01", "2026-12-31", [plainBill]), 5000);
// Multi-day: Sara does day 1, Ali day 2; a blow-dry added at the counter on day 2.
// Each day keeps its booked amount; the one bill decides who earned what.
const day = (id: string, date: string, n: number, staff: string) => appt({ id, date, dayNumber: n, totalDays: 2, bookingGroupId: "g",
  staffId: staff, staffIds: undefined, serviceIds: ["colour"], totalAmount: 8000 });
const days = [day("d1", "2026-12-05", 1, "sara"), day("d2", "2026-12-06", 2, "ali")];
const multiBill = { id: "m", appointmentId: "d1", date: "2026-12-06", total: 18000, staffId: "sara", staffIds: ["sara", "ali"], items: [
  { id: "1", type: "service", sourceId: "colour", description: "Colour (Day 1 · 2026-12-05)", qty: 1, unitPrice: 8000, total: 8000, staffId: "sara" },
  { id: "2", type: "service", sourceId: "colour", description: "Colour (Day 2 · 2026-12-06)", qty: 1, unitPrice: 8000, total: 8000, staffId: "ali" },
  { id: "3", type: "service", sourceId: "blowdry", description: "Blow-dry", qty: 1, unitPrice: 2000, total: 2000, staffId: "ali" },
] } as unknown as SalonInvoice;
assert.equal(revenueInPeriod(ref("sara"), days, services, "2026-12-01", "2026-12-31", [multiBill]), 8000);
assert.equal(revenueInPeriod(ref("ali"), days, services, "2026-12-01", "2026-12-31", [multiBill]), 10000);
// Ali's money lands on day 2 (a payout period ending on day 1 doesn't include it).
assert.equal(revenueInPeriod(ref("ali"), days, services, "2026-12-01", "2026-12-05", [multiBill]), 0);
// One line covering both days (per-day breakdown), done by Sara.
const merged = { ...multiBill, total: 16000, items: [
  { id: "1", type: "service", sourceId: "colour", description: "Colour", qty: 2, unitPrice: 8000, total: 16000, staffId: "sara",
    dayBreakdown: [{ label: "Day 1 · 2026-12-05", amount: 8000 }, { label: "Day 2 · 2026-12-06", amount: 8000 }] },
] } as unknown as SalonInvoice;
assert.equal(revenueInPeriod(ref("sara"), days, services, "2026-12-01", "2026-12-31", [merged]), 16000);
assert.equal(revenueInPeriod(ref("ali"), days, services, "2026-12-01", "2026-12-31", [merged]), 0);
console.log("commission-split ok");

// Daily report: a shared sale is split by "done by", not credited wholly to the first name.
const shared = { staffName: "Sara, Ali", staffId: "sara", staffIds: ["sara", "ali"], items: [{ total: 8000, staffId: "sara" }, { total: 2000, staffId: "ali" }] };
assert.deepEqual(staffSplit(shared, 5000), [{ name: "Sara", amount: 4000 }, { name: "Ali", amount: 1000 }]); // half received as advance
assert.deepEqual(staffSplit({ ...shared, items: [{ total: 10000 }] }, 10000), [{ name: "Sara", amount: 5000 }, { name: "Ali", amount: 5000 }]);
assert.deepEqual(staffSplit({ staffName: "Sara", staffId: "sara" }, 3000), [{ name: "Sara", amount: 3000 }]);
assert.deepEqual(staffSplit({ staffName: "" }, 3000), [{ name: "Unassigned", amount: 3000 }]);
