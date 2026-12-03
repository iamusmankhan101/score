// Self-check: commission follows who did each service — run: npx tsx lib/commission-split.check.ts
import assert from "node:assert/strict";
import { staffRevenueFromAppointment, walkInShare } from "./payouts";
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
console.log("commission-split ok");
