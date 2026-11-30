/**
 * Staff fines and after-hours pay, settled through Payouts.
 *
 * Fines live on the staff record (Staff.fines). A payout deducts every fine
 * dated inside its period — the same period rule attendance deductions use, so
 * a fine is never taken twice as long as pay periods don't overlap — and keeps
 * a copy on the payout for the slip.
 *
 * After-hours pay: a client service a stylist finishes after `after` (e.g.
 * 21:00, the end of duty) is paid as extra work — a % of its value or a fixed
 * amount per service, set in Payouts → Fines & extra pay.
 */

// No imports on purpose: settings-store reads DEFAULT_STAFF_RULES while it loads.
// The after-hours calculation is afterHoursWork in lib/payouts.ts.

export interface StaffFine {
  id: string;
  /** YYYY-MM-DD the fine is for. */
  date: string;
  amount: number;
  reason: string;
  note?: string;
}

export interface FineReason { label: string; amount: number }

export interface StaffRules {
  fineReasons: FineReason[];
  afterHours: {
    enabled: boolean;
    after: string;
    mode: "percent" | "fixed";
    value: number;
    /** When fixed, pay one shared pool or the amount for every service. */
    fixedAllocation?: "shared" | "perService";
  };
}

/** A starting list every salon can edit. Amount 0 = typed in each time (e.g. a refund recovered). */
export const DEFAULT_STAFF_RULES: StaffRules = {
  fineReasons: [
    { label: "Mobile phone during service", amount: 100 },
    { label: "Work area not clean", amount: 100 },
    { label: "Product wastage / personal use", amount: 100 },
    { label: "Client complaint (verified)", amount: 200 },
    { label: "Refund recovery", amount: 0 },
  ],
  afterHours: { enabled: false, after: "21:00", mode: "percent", value: 10, fixedAllocation: "shared" },
};

export function resolveStaffRules(saved: Partial<StaffRules> | undefined): StaffRules {
  return {
    fineReasons: Array.isArray(saved?.fineReasons) ? saved.fineReasons : DEFAULT_STAFF_RULES.fineReasons,
    afterHours: { ...DEFAULT_STAFF_RULES.afterHours, ...saved?.afterHours },
  };
}

/** Fines dated inside [start, end]. */
export function finesInPeriod(fines: StaffFine[] | undefined, start: string, end: string): StaffFine[] {
  return (fines ?? []).filter((f) => f.date >= start && f.date <= end).sort((a, b) => a.date.localeCompare(b.date));
}
