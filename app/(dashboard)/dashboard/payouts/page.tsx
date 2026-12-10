"use client";

import { useState, useEffect, useMemo } from "react";
import { getStoredStaff, getStoredAppointments, getStoredServices } from "@/lib/storage";
import { getPayouts, savePayouts, lastPayoutEnd, revenueInPeriod, daysPaidFor, afterHoursWork, afterHoursPay, type Payout, type PayoutStatus } from "@/lib/payouts";
import { finesInPeriod, resolveStaffRules } from "@/lib/staff-rules";
import { AddFineModal, StaffRulesModal } from "@/components/staff-fines";
import { timezoneFromSettings } from "@/lib/appointment-time";
import { getAttendanceSummary, standardHoursFor, leaveAllowanceFor, type AttendanceSummary } from "@/lib/attendance";
import type { Staff, Appointment, Service, StaffPayType } from "@/lib/types";
import { upsellInPeriod, upsellIncentive } from "@/lib/upsell";
import { getSalonInvoices, type SalonInvoice } from "@/lib/salon-invoices";
import { fmtCurrency as fmt } from "@/lib/format";
import {
  Wallet, X, Trash2, Clock, TrendingUp, Users as UsersIcon,
  CheckCircle2, Banknote, FileDown, AlertCircle, RefreshCw, Check,
} from "lucide-react";
import PageTitle from "@/components/page-title";
import PayoutSlipPrint from "@/components/payout-slip-print";
import { settingsStore } from "@/lib/settings-store";
import { getActiveSection, inSection } from "@/lib/sections";

const PAY_METHOD_OPTIONS = ["cash", "bank", "jazzcash", "easypaisa", "card", "other"];

function todayStr() { return new Date().toISOString().slice(0, 10); }
function startOfMonth() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; }
function addDays(dateStr: string, days: number) {
  return new Date(new Date(dateStr + "T00:00:00").getTime() + days * 86400000).toISOString().slice(0, 10);
}
function fmtDate(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function salaryAfterAttendance(salary: number, attendance: AttendanceSummary, weeklyOffAdjustments = 0): { salary: number; dailyRate: number; deduction: number; absenceUnits: number; weeklyOffAdjustments: number } {
  const dailyRate = salary / 30;
  const rawAbsenceUnits = attendance.absent + attendance.latesAsAbsent + attendance.unmarkedAbsent;
  const appliedWeeklyOffAdjustments = Math.min(rawAbsenceUnits, Math.max(0, Math.floor(weeklyOffAdjustments)));
  const absenceUnits = rawAbsenceUnits - appliedWeeklyOffAdjustments;
  const unpaidLeave = Math.max(0, attendance.leave - attendance.paidLeave);
  const deduction = Math.round(dailyRate * (absenceUnits + unpaidLeave));
  return { salary: Math.max(0, salary - deduction), dailyRate, deduction, absenceUnits, weeklyOffAdjustments: appliedWeeklyOffAdjustments };
}

const inp: React.CSSProperties = { padding: "9px 12px", borderRadius: 8, border: "1px solid #e8e8f0", fontSize: 13, color: "#1a1a2e", outline: "none", width: "100%", boxSizing: "border-box" };
const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "#9898b0", textTransform: "uppercase", letterSpacing: "0.06em" };

// ── Process Payout Modal ────────────────────────────────────────────────────
function ProcessPayoutModal({ staff, appointments, services, payouts, staffMembers, onClose, onSave }: {
  staff: Staff; appointments: Appointment[]; services: Service[]; payouts: Payout[]; staffMembers: Staff[]; onClose: () => void;
  onSave: (p: Omit<Payout, "id" | "createdAt">) => void;
}) {
  const lastEnd = lastPayoutEnd(staff.id, payouts);
  const defaultStart = lastEnd ? addDays(lastEnd, 1) : startOfMonth();

  const [form, setForm] = useState({
    periodStart: defaultStart,
    periodEnd: todayStr(),
    payType: staff.payType ?? "commission",
    commissionRate: staff.commissionRate ? String(staff.commissionRate) : "",
    salaryAmount: staff.baseSalary ? String(staff.baseSalary) : "",
    dailyRate: staff.dailyRate ? String(staff.dailyRate) : "",
    daysOverride: "",
    upsellRate: staff.upsellCommissionRate ? String(staff.upsellCommissionRate) : "",
    adjustment: "",
    adjustmentNote: "",
    weeklyOffWorkedDate: "",
    weeklyOffWorkedDates: [] as string[],
    paymentMethod: "cash",
    notes: "",
    markPaidNow: true,
  });
  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const [done, setDone] = useState(false);

  // Read here rather than threaded through props: the modal needs the bills for
  // both walk-in revenue and upsell, and nothing it does changes them.
  const invoices = useMemo(() => getSalonInvoices(), []);
  const staffRef = useMemo(() => ({ id: staff.id, name: staff.name }), [staff.id, staff.name]);
  const revenue = useMemo(
    () => revenueInPeriod(staffRef, appointments, services, form.periodStart, form.periodEnd, invoices),
    [staffRef, appointments, services, form.periodStart, form.periodEnd, invoices],
  );
  const hasTeamRevenue = useMemo(() => appointments.some((a) =>
    a.status === "completed" && a.date >= form.periodStart && a.date <= form.periodEnd &&
    a.serviceIds.some((sid) => {
      const sv = services.find((s) => s.id === sid);
      return sv?.multiStylist && sv.assignedStaffIds.includes(staff.id);
    })
  ), [appointments, services, staff.id, form.periodStart, form.periodEnd]);
  const rate = Number(form.commissionRate) || 0;
  const commissionAmount = Math.round(revenue * rate / 100);
  const salaryAmount = Number(form.salaryAmount) || 0;
  const fuelAllowance = staff.fuelAllowance ?? 0;

  // Services sold on top of what the client booked. Read straight from the
  // invoices rather than the appointments, which only record the booking.
  const upsell = useMemo(
    () => upsellInPeriod(staffRef, invoices, appointments, services, form.periodStart, form.periodEnd),
    [staffRef, invoices, appointments, services, form.periodStart, form.periodEnd],
  );
  const upsellRate = Number(form.upsellRate) || 0;
  const upsellAmount = upsellIncentive(upsell.value, upsellRate);

  // Deduct attendance from the basic salary at one-thirtieth per absence.
  // Fuel allowance remains fixed and is added separately below.
  const attendance: AttendanceSummary = useMemo(
    // Passed as a bare property rather than the whole `staff` object so the
    // dependency list stays property-specific and the memo is preserved.
    () => getAttendanceSummary(
      staff.id, form.periodStart, form.periodEnd, undefined,
      leaveAllowanceFor({ paidLeavesPerMonth: staff.paidLeavesPerMonth }),
      standardHoursFor({ standardHoursPerDay: staff.standardHoursPerDay }),
      { weeklyOffDays: staff.weeklyOffDays },
    ),
    [staff.id, form.periodStart, form.periodEnd, staff.paidLeavesPerMonth, staff.standardHoursPerDay, staff.weeklyOffDays],
  );
  const absenceUnitsBeforeAdjustment = attendance.absent + attendance.latesAsAbsent + attendance.unmarkedAbsent;
  const weeklyOffAdjustments = form.weeklyOffWorkedDates.length;
  const salaryBreakdown = salaryAfterAttendance(salaryAmount, attendance, weeklyOffAdjustments);
  const proratedSalary = salaryBreakdown.salary;
  // Per-day pay: rate × days worked. Days default to what Attendance shows, but can be overridden.
  const dailyRate = Number(form.dailyRate) || 0;
  const autoDays = daysPaidFor(attendance);
  const daysWorked = form.daysOverride !== "" ? Math.max(0, Number(form.daysOverride) || 0) : autoDays;
  const dailyAmount = Math.round(dailyRate * daysWorked);

  const addWeeklyOffWorkedDate = () => {
    const date = form.weeklyOffWorkedDate;
    if (!date || date < form.periodStart || date > form.periodEnd || form.weeklyOffWorkedDates.includes(date) || form.weeklyOffWorkedDates.length >= absenceUnitsBeforeAdjustment) return;
    setForm((current) => ({
      ...current,
      weeklyOffWorkedDate: "",
      weeklyOffWorkedDates: [...current.weeklyOffWorkedDates, date].sort(),
    }));
  };

  const removeWeeklyOffWorkedDate = (date: string) => {
    setForm((current) => ({ ...current, weeklyOffWorkedDates: current.weeklyOffWorkedDates.filter((item) => item !== date) }));
  };

  // The upsell incentive is added whatever the pay type: it rewards making the
  // sale, which a salaried stylist can do just as well as a commissioned one.
  const payBeforeUpsell = (form.payType === "commission" ? commissionAmount
    : form.payType === "both" ? commissionAmount + proratedSalary
    : form.payType === "daily" ? dailyAmount
    : proratedSalary) + fuelAllowance;
  const baseAmount = payBeforeUpsell + upsellAmount;
  // Fines dated in the period come off; client work after duty hours is paid on top (lib/staff-rules.ts).
  const fines = finesInPeriod(staff.fines, form.periodStart, form.periodEnd);
  const finesTotal = fines.reduce((s, f) => s + f.amount, 0);
  const rules = resolveStaffRules(settingsStore.staffRules);
  const lateWork = useMemo(
    () => rules.afterHours.enabled
      ? afterHoursWork(staffRef, appointments, services, invoices, form.periodStart, form.periodEnd, rules.afterHours.after, timezoneFromSettings(settingsStore as unknown as Record<string, unknown>))
      : { count: 0, value: 0 },
    [rules.afterHours.enabled, rules.afterHours.after, staffRef, appointments, services, invoices, form.periodStart, form.periodEnd],
  );
  const participatingStaff = useMemo(() => {
    if (!rules.afterHours.enabled || rules.afterHours.mode !== "fixed" || rules.afterHours.fixedAllocation !== "shared") return 1;
    return staffMembers.filter((member) => member.isActive).filter((member) =>
      afterHoursWork({ id: member.id, name: member.name }, appointments, services, invoices,
        form.periodStart, form.periodEnd, rules.afterHours.after,
        timezoneFromSettings(settingsStore as unknown as Record<string, unknown>)).count > 0
    ).length || 1;
  }, [rules.afterHours.enabled, rules.afterHours.mode, rules.afterHours.fixedAllocation, rules.afterHours.after, staffMembers, appointments, services, invoices, form.periodStart, form.periodEnd]);
  const lateWorkPay = afterHoursPay(lateWork, rules.afterHours, participatingStaff);
  const adjustment = Number(form.adjustment) || 0;
  const total = baseAmount + lateWorkPay - finesTotal + adjustment;

  const canSubmit = Boolean(form.periodStart && form.periodEnd && form.periodEnd >= form.periodStart && total > 0);

  const handleSave = () => {
    if (!canSubmit) return;
    onSave({
      staffId: staff.id,
      staffName: staff.name,
      periodStart: form.periodStart,
      periodEnd: form.periodEnd,
      payType: form.payType as StaffPayType,
      revenueGenerated: revenue,
      commissionRate: (form.payType === "commission" || form.payType === "both") ? rate : undefined,
      dailyRate: form.payType === "daily" ? dailyRate : undefined,
      daysWorked: form.payType === "daily" ? daysWorked : undefined,
      fuelAllowance: fuelAllowance > 0 ? fuelAllowance : undefined,
      upsellValue: upsell.value > 0 ? upsell.value : undefined,
      upsellRate: upsellAmount > 0 ? upsellRate : undefined,
      upsellAmount: upsellAmount > 0 ? upsellAmount : undefined,
      baseAmount,
      ...(fines.length ? { fines: fines.map(({ date, amount, reason, note }) => ({ date, amount, reason, ...(note ? { note } : {}) })), finesTotal } : {}),
      ...(lateWorkPay > 0 ? { afterHoursCount: lateWork.count, afterHoursPay: lateWorkPay } : {}),
      weeklyOffAttendanceAdjustments: salaryBreakdown.weeklyOffAdjustments || undefined,
      weeklyOffWorkedDates: salaryBreakdown.weeklyOffAdjustments ? form.weeklyOffWorkedDates : undefined,
      adjustment,
      adjustmentNote: form.adjustmentNote.trim() || undefined,
      totalAmount: total,
      status: form.markPaidNow ? "paid" : "pending",
      paymentMethod: form.markPaidNow ? form.paymentMethod : undefined,
      paidDate: form.markPaidNow ? todayStr() : undefined,
      notes: form.notes.trim() || undefined,
    });
    setDone(true);
  };

  if (done) return (
    <div onClick={onClose} className="modal-overlay" style={{ zIndex: 100 }}>
      <div onClick={(e) => e.stopPropagation()} className="modal-sheet" style={{ background: "#fff", borderRadius: 20, width: 360, maxWidth: "100%", padding: "48px 32px", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ width: 64, height: 64, borderRadius: "50%", background: "#ecfdf5", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", fontSize: 28, color: "#059669" }}>✓</div>
        <div style={{ fontWeight: 700, fontSize: 18, color: "#1a1a2e", marginBottom: 8 }}>
          {form.markPaidNow ? "Payout Recorded" : "Payout Saved as Pending"}
        </div>
        <div style={{ fontSize: 13, color: "#9898b0", marginBottom: 24 }}>{fmt(total)} for {staff.name}</div>
        <button onClick={onClose} style={{ padding: "10px 32px", borderRadius: 10, background: "#7C3AED", border: "none", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Done</button>
      </div>
    </div>
  );

  return (
    <div onClick={onClose} className="modal-overlay" style={{ zIndex: 100 }}>
      <div onClick={(e) => e.stopPropagation()} className="modal-sheet" style={{ background: "#fff", borderRadius: 20, width: 460, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ padding: "22px 24px 18px", borderBottom: "1px solid #f0f0f8", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: "#1a1a2e" }}>Process Payout</div>
            <div style={{ fontSize: 12, color: "#9898b0", marginTop: 2 }}>{staff.name}</div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", display: "flex" }}><X size={18} color="#6b6b8a" /></button>
        </div>
        <div style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={label}>Period Start</label>
              <input type="date" style={inp} value={form.periodStart} onChange={(e) => set("periodStart", e.target.value)} />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={label}>Period End</label>
              <input type="date" style={inp} value={form.periodEnd} onChange={(e) => set("periodEnd", e.target.value)} />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={label}>Pay Type for This Payout</label>
            <div style={{ display: "flex", gap: 6, background: "#f4f4f9", border: "1px solid #e3e0eb", borderRadius: 10, padding: 4 }}>
              {([["commission", "Commission"], ["salary", "Fixed Salary"], ["both", "Both"], ["daily", "Per Day"]] as const).map(([val, lbl]) => {
                const active = form.payType === val;
                return (
                  <button key={val} type="button" onClick={() => set("payType", val)}
                    style={{
                      flex: 1, padding: "8px 0", borderRadius: 8, border: "none",
                      background: active ? "#7C3AED" : "transparent",
                      color: active ? "#fff" : "#6b6b8a", fontSize: 12, fontWeight: 700, cursor: "pointer",
                      transition: "all 0.15s",
                    }}>
                    {lbl}
                  </button>
                );
              })}
            </div>
            <div style={{ fontSize: 11, color: "#b0b0c8" }}>
              Defaults to {staff.name}&rsquo;s saved pay type — changing it here only affects this payout.
            </div>
          </div>

          {(form.payType === "commission" || form.payType === "both") && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={label}>Commission Rate (%)</label>
                <input type="number" min="0" max="100" style={inp} value={form.commissionRate} onChange={(e) => set("commissionRate", e.target.value)} placeholder="e.g. 30" />
              </div>
              <div style={{ padding: "12px 14px", borderRadius: 10, background: "#f9f9fb", border: "1px solid #f0f0f8", display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b6b8a" }}>
                  <span>Revenue generated in period</span><span style={{ fontWeight: 700, color: "#1a1a2e" }}>{fmt(revenue)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b6b8a" }}>
                  <span>Commission ({rate}%)</span><span style={{ fontWeight: 700, color: "#1a1a2e" }}>{fmt(commissionAmount)}</span>
                </div>
                {hasTeamRevenue && (
                  <div style={{ fontSize: 11, color: "#7C3AED" }}>Includes an even split of revenue from team services done with other stylists.</div>
                )}
              </div>
            </>
          )}

          {/* Upsell incentive — offered whatever the pay type */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={label}>Upsell Incentive (%)</label>
            <input type="number" min="0" max="100" style={inp} value={form.upsellRate}
              onChange={(e) => set("upsellRate", e.target.value)} placeholder="e.g. 10" />
            <div style={{ fontSize: 11, color: "#b0b0c8" }}>
              Paid on services sold beyond what the client booked, on top of any commission. Defaults to
              {staff.upsellCommissionRate ? ` ${staff.name}'s saved ${staff.upsellCommissionRate}%` : " the rate on their Staff record"}.
            </div>
          </div>

          {upsell.value > 0 && (
            <div style={{ padding: "12px 14px", borderRadius: 10, background: "#fffbeb", border: "1px solid #fde68a", display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#92400e" }}>
                <span>Upsold services ({upsell.lines.length} sale{upsell.lines.length === 1 ? "" : "s"})</span>
                <span style={{ fontWeight: 700, color: "#78350f" }}>{fmt(upsell.value)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#92400e" }}>
                <span>Incentive ({upsellRate}%)</span>
                <span style={{ fontWeight: 700, color: "#78350f" }}>{fmt(upsellAmount)}</span>
              </div>
              <div style={{ maxHeight: 108, overflowY: "auto", display: "flex", flexDirection: "column", gap: 3, marginTop: 2 }}>
                {upsell.lines.slice(0, 8).map((line, i) => (
                  <div key={`${line.invoiceNumber}-${i}`} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 11, color: "#a16207" }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {line.serviceName}{line.qty > 1 ? ` ×${line.qty}` : ""} · {line.invoiceNumber}
                    </span>
                    <span style={{ whiteSpace: "nowrap" }}>{fmt(line.amount)}</span>
                  </div>
                ))}
                {upsell.lines.length > 8 && (
                  <div style={{ fontSize: 11, color: "#c49a3a" }}>+{upsell.lines.length - 8} more</div>
                )}
              </div>
            </div>
          )}

          {form.payType === "daily" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={label}>Daily Rate (PKR)</label>
                  <input type="number" min="0" style={inp} value={form.dailyRate} onChange={(e) => set("dailyRate", e.target.value)} placeholder="e.g. 2000" />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={label}>Days Worked</label>
                  <input type="number" min="0" step="0.5" style={inp} value={form.daysOverride} onChange={(e) => set("daysOverride", e.target.value)} placeholder={`Auto: ${autoDays}`} />
                </div>
              </div>
              <div style={{ fontSize: 12, color: "#6b6b8a" }}>
                {attendance.present} present · {attendance.late} late · {attendance.halfDay} half-day · {attendance.paidLeave} paid leave from Attendance = {autoDays} day{autoDays === 1 ? "" : "s"}. Type a number above to override.
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b6b8a", padding: "0 2px" }}>
                <span>Per-day pay</span><span style={{ fontWeight: 700, color: "#1a1a2e" }}>{daysWorked} × {fmt(dailyRate)} = {fmt(dailyAmount)}</span>
              </div>
            </div>
          )}

          {(form.payType === "salary" || form.payType === "both") && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={label}>Basic Salary (PKR)</label>
                <input type="number" min="0" style={inp} value={form.salaryAmount} onChange={(e) => set("salaryAmount", e.target.value)} placeholder="e.g. 30000" />
              </div>
              <div style={{ padding: "12px 14px", borderRadius: 10, background: "#f9f9fb", border: "1px solid #f0f0f8", display: "flex", flexDirection: "column", gap: 6 }}>
                {attendance.markedDays === 0 ? (
                  <div style={{ fontSize: 12, color: "#6b6b8a" }}>No attendance recorded for this period — paying full salary.</div>
                ) : (
                  <>
                    <div style={{ fontSize: 12, color: "#6b6b8a" }}>
                      {attendance.present} present · {attendance.late} late · {attendance.halfDay} half-day · {attendance.absent} absent · {attendance.leave} leave
                      {attendance.unmarkedAbsent > 0 && <span style={{ color: "#dc2626", fontWeight: 700 }}> · {attendance.unmarkedAbsent} unmarked day{attendance.unmarkedAbsent === 1 ? "" : "s"} counted as absent</span>}
                      {attendance.latesAsAbsent > 0 && <span style={{ color: "#dc2626", fontWeight: 700 }}> · {attendance.latesAsAbsent} late{attendance.latesAsAbsent === 1 ? "" : "s"} counted as absent</span>}
                      {attendance.leave > 0 && <span style={{ color: "#b0b0c8" }}> ({attendance.paidLeave} paid{attendance.leaveAllowance ? ` of ${attendance.leaveAllowance} allowed` : ""})</span>}
                      <span style={{ color: "#b0b0c8" }}> · {attendance.markedDays} day{attendance.markedDays === 1 ? "" : "s"} marked</span>
                    </div>
                    {attendance.daysWithTimes > 0 && (
                      <div style={{ fontSize: 11.5, color: "#6b6b8a" }}>
                        {attendance.hoursWorked}h clocked of {attendance.expectedHours}h expected
                        <span style={{ color: "#b0b0c8" }}> over {attendance.daysWithTimes} day{attendance.daysWithTimes === 1 ? "" : "s"} with times</span>
                        {attendance.shortfallHours > 0 && (
                          <span style={{ color: "#d97706", fontWeight: 700 }}> · {attendance.shortfallHours}h short (reference)</span>
                        )}
                      </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b6b8a" }}>
                      <span>Attendance deduction ({salaryBreakdown.absenceUnits} absent × {fmt(salaryBreakdown.dailyRate)} per day)</span>
                      <span style={{ fontWeight: 700, color: "#1a1a2e" }}>{fmt(salaryAmount)} − {fmt(salaryBreakdown.deduction)} = {fmt(proratedSalary)}</span>
                    </div>
                  </>
                )}
              </div>
              <div style={{ padding: "12px 14px", borderRadius: 10, background: "#f5f3ff", border: "1px solid #e9d5ff", display: "flex", flexDirection: "column", gap: 5 }}>
                <label style={{ ...label, color: "#6d28d9" }}>Attendance Adjustment — Weekly Off Worked</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="date"
                    min={form.periodStart}
                    max={form.periodEnd}
                    style={{ ...inp, flex: 1 }}
                    value={form.weeklyOffWorkedDate}
                    onChange={(e) => set("weeklyOffWorkedDate", e.target.value)}
                    aria-label="Weekly off worked date"
                  />
                  <button
                    type="button"
                    onClick={addWeeklyOffWorkedDate}
                    disabled={!form.weeklyOffWorkedDate || form.weeklyOffWorkedDates.length >= absenceUnitsBeforeAdjustment}
                    style={{ padding: "9px 13px", borderRadius: 8, border: "1px solid #ddd6fe", background: "#fff", color: "#6d28d9", fontSize: 12, fontWeight: 800, cursor: "pointer", whiteSpace: "nowrap", opacity: !form.weeklyOffWorkedDate || form.weeklyOffWorkedDates.length >= absenceUnitsBeforeAdjustment ? 0.5 : 1 }}
                  >
                    Add Date
                  </button>
                </div>
                {form.weeklyOffWorkedDates.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {form.weeklyOffWorkedDates.map((date) => (
                      <span key={date} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 8px", borderRadius: 20, background: "#ede9fe", color: "#6d28d9", fontSize: 11, fontWeight: 750 }}>
                        {fmtDate(date)}
                        <button type="button" onClick={() => removeWeeklyOffWorkedDate(date)} aria-label={`Remove ${date}`} style={{ border: 0, background: "transparent", color: "#7c3aed", cursor: "pointer", padding: 0, fontWeight: 900 }}>×</button>
                      </span>
                    ))}
                  </div>
                )}
                <div style={{ fontSize: 11, color: "#7c6f9e" }}>
                  Each weekly-off day worked cancels one absence deduction, up to {absenceUnitsBeforeAdjustment} day{absenceUnitsBeforeAdjustment === 1 ? "" : "s"}.
                </div>
              </div>
            </>
          )}
          {fuelAllowance > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b6b8a", padding: "0 2px" }}>
              <span>Fixed fuel allowance (attendance not applied)</span><span style={{ fontWeight: 700, color: "#1a1a2e" }}>{fmt(fuelAllowance)}</span>
            </div>
          )}
          {form.payType === "salary" && fuelAllowance > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b6b8a", padding: "0 2px" }}>
              <span>Basic Salary + Fuel</span><span style={{ fontWeight: 700, color: "#1a1a2e" }}>{fmt(proratedSalary)} + {fmt(fuelAllowance)} = {fmt(proratedSalary + fuelAllowance)}</span>
            </div>
          )}
          {form.payType === "both" && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6b6b8a", padding: "0 2px" }}>
              <span>Commission + Salary + Fuel</span><span style={{ fontWeight: 700, color: "#1a1a2e" }}>{fmt(commissionAmount)} + {fmt(proratedSalary)} + {fmt(fuelAllowance)} = {fmt(baseAmount)}</span>
            </div>
          )}

          {lateWorkPay > 0 && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#059669", padding: "0 2px" }}>
              <span>After-hours work ({lateWork.count} service{lateWork.count === 1 ? "" : "s"} after {rules.afterHours.after}{rules.afterHours.mode === "fixed" && rules.afterHours.fixedAllocation === "shared" ? ` · split across ${participatingStaff}` : ""})</span>
              <span style={{ fontWeight: 700 }}>+ {fmt(lateWorkPay)}</span>
            </div>
          )}
          {fines.length > 0 && (
            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#fef2f2", border: "1px solid #fecaca", display: "flex", flexDirection: "column", gap: 4 }}>
              {fines.map((f, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#991b1b" }}>
                  <span>{f.date} · {f.reason}{f.note ? ` — ${f.note}` : ""}</span><span>− {fmt(f.amount)}</span>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 800, color: "#991b1b", borderTop: "1px solid #fecaca", paddingTop: 4 }}>
                <span>Fines</span><span>− {fmt(finesTotal)}</span>
              </div>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={label}>Adjustment (+/-)</label>
              <input type="number" style={inp} value={form.adjustment} onChange={(e) => set("adjustment", e.target.value)} placeholder="e.g. 500 or -200" />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={label}>Adjustment Note</label>
              <input type="text" style={inp} value={form.adjustmentNote} onChange={(e) => set("adjustmentNote", e.target.value)} placeholder="e.g. Bonus" />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 14px", borderRadius: 10, background: "#f5f3ff" }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#6d28d9" }}>Total Payout</span>
            <span style={{ fontSize: 18, fontWeight: 900, color: "#6d28d9" }}>{fmt(total)}</span>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
            <input type="checkbox" checked={form.markPaidNow} onChange={(e) => set("markPaidNow", e.target.checked)}
              style={{ width: 14, height: 14, accentColor: "#7C3AED", cursor: "pointer" }} />
            <span style={{ fontSize: 12, color: "#6b6b8a", fontWeight: 500 }}>Mark as paid now (otherwise saved as pending)</span>
          </label>

          {form.markPaidNow && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={label}>Payment Method</label>
              <select style={{ ...inp, background: "#fff" }} value={form.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value)}>
                {PAY_METHOD_OPTIONS.map((m) => <option key={m} value={m}>{m.charAt(0).toUpperCase() + m.slice(1)}</option>)}
              </select>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={label}>Notes</label>
            <textarea style={{ ...inp, resize: "none", lineHeight: 1.5 }} rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Optional" />
          </div>

          <div style={{ display: "flex", gap: 10, paddingTop: 4 }}>
            <button onClick={onClose} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid #e8e8f0", background: "#fff", fontSize: 13, fontWeight: 600, color: "#6b6b8a", cursor: "pointer" }}>Cancel</button>
            <button onClick={handleSave} disabled={!canSubmit} style={{ flex: 2, padding: "11px 0", borderRadius: 10, border: "none", background: canSubmit ? "#7C3AED" : "#e8e8f0", fontSize: 13, fontWeight: 600, color: canSubmit ? "#fff" : "#b0b0c8", cursor: canSubmit ? "pointer" : "not-allowed" }}>
              {form.markPaidNow ? "Record Payout" : "Save as Pending"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Mark Paid Modal ──────────────────────────────────────────────────────────
function MarkPaidModal({ payout, onClose, onConfirm }: { payout: Payout; onClose: () => void; onConfirm: (method: string, date: string) => void }) {
  const [method, setMethod] = useState("cash");
  const [date, setDate] = useState(todayStr());
  return (
    <div onClick={onClose} className="modal-overlay" style={{ zIndex: 200 }}>
      <div onClick={(e) => e.stopPropagation()} className="modal-sheet" style={{ background: "#fff", borderRadius: 20, width: 360, maxWidth: "100%", padding: "28px 26px", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ fontWeight: 700, fontSize: 16, color: "#1a1a2e", marginBottom: 4 }}>Mark Payout as Paid</div>
        <div style={{ fontSize: 13, color: "#9898b0", marginBottom: 18 }}>{payout.staffName} · {fmt(payout.totalAmount)}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={label}>Payment Method</label>
            <select style={{ ...inp, background: "#fff" }} value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAY_METHOD_OPTIONS.map((m) => <option key={m} value={m}>{m.charAt(0).toUpperCase() + m.slice(1)}</option>)}
            </select>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={label}>Paid Date</label>
            <input type="date" style={inp} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div style={{ display: "flex", gap: 10, paddingTop: 4 }}>
            <button onClick={onClose} style={{ flex: 1, padding: "11px 0", borderRadius: 10, border: "1px solid #e8e8f0", background: "#fff", fontSize: 13, fontWeight: 600, color: "#6b6b8a", cursor: "pointer" }}>Cancel</button>
            <button onClick={() => onConfirm(method, date)} style={{ flex: 2, padding: "11px 0", borderRadius: 10, border: "none", background: "#059669", fontSize: 13, fontWeight: 600, color: "#fff", cursor: "pointer" }}>Confirm Paid</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Delete Confirm Modal ──────────────────────────────────────────────────────
function DeleteConfirmModal({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div onClick={onCancel} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 20, width: 340, padding: "32px 28px", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#fef2f2", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}>
          <Trash2 size={22} color="#dc2626" />
        </div>
        <div style={{ fontWeight: 700, fontSize: 17, color: "#1a1a2e", marginBottom: 8 }}>Delete Payout Record?</div>
        <div style={{ fontSize: 13, color: "#6b6b8a", marginBottom: 24 }}>This cannot be undone.</div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onCancel} style={{ flex: 1, padding: "10px 0", borderRadius: 10, border: "1px solid #e8e8f0", background: "#fff", fontSize: 13, fontWeight: 600, color: "#6b6b8a", cursor: "pointer" }}>Cancel</button>
          <button onClick={onConfirm} style={{ flex: 1, padding: "10px 0", borderRadius: 10, border: "none", background: "#dc2626", fontSize: 13, fontWeight: 600, color: "#fff", cursor: "pointer" }}>Delete</button>
        </div>
      </div>
    </div>
  );
}

const STATUS_META: Record<PayoutStatus, { label: string; color: string; bg: string }> = {
  pending: { label: "Pending", color: "#d97706", bg: "#fffbeb" },
  paid:    { label: "Paid",    color: "#059669", bg: "#ecfdf5" },
};

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function PayoutsPage() {
  const [staffList, setStaffList] = useState<Staff[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [invoices, setInvoices] = useState<SalonInvoice[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [processingFor, setProcessingFor] = useState<Staff | null>(null);
  const [finingFor, setFiningFor] = useState<{ staff: Staff; since: string } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [markPaidTarget, setMarkPaidTarget] = useState<Payout | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Payout | null>(null);
  const [viewingSlipFor, setViewingSlipFor] = useState<Payout | null>(null);
  const [historyFilter, setHistoryFilter] = useState<"all" | PayoutStatus>("all");
  const [mobileTab, setMobileTab] = useState<PayoutStatus>("pending");
  const [syncFailed, setSyncFailed] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  // Strict-locked to the active dashboard section, same rule as Staff —
  // Payout records have no section of their own, so relevance is derived
  // from which section their staff member currently belongs to.
  const activeSection = getActiveSection();

  useEffect(() => {
    const allStaff = getStoredStaff();
    const scopedStaffIds = new Set(
      allStaff.filter(s => inSection(s, activeSection)).map(s => s.id)
    );
    setStaffList(allStaff.filter(s => scopedStaffIds.has(s.id)));
    setAppointments(getStoredAppointments().filter(a => inSection(a, activeSection)));
    setServices(getStoredServices().filter(sv => inSection(sv, activeSection)));
    // Upsell is read off the bills, which the roster's estimates need too.
    setInvoices(getSalonInvoices().filter(inv => inSection(inv, activeSection)));
    setPayouts(getPayouts().filter(p => scopedStaffIds.has(p.staffId)));
  }, [activeSection]);

  const persistPayouts = async (updatedScoped: Payout[]) => {
    setPayouts(updatedScoped);
    // `payouts` state only ever holds the active section's subset, so saving
    // it directly would silently wipe out every other section's payout
    // history. Merge the updated scoped list back against a fresh read of
    // everything else instead of persisting the subset on its own.
    const allStaff = getStoredStaff();
    const scopedStaffIds = new Set(
      allStaff.filter(s => inSection(s, activeSection)).map(s => s.id)
    );
    const otherSectionPayouts = getPayouts().filter(p => !scopedStaffIds.has(p.staffId));
    const dbSaved = await savePayouts([...updatedScoped, ...otherSectionPayouts]);
    setSyncFailed(!dbSaved);
  };

  async function retrySync() {
    setRetryingSync(true);
    try {
      const dbSaved = await savePayouts(getPayouts());
      setSyncFailed(!dbSaved);
    } finally {
      setRetryingSync(false);
    }
  }

  const handleAddPayout = (data: Omit<Payout, "id" | "createdAt">) => {
    const entry: Payout = { ...data, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    persistPayouts([entry, ...payouts]);
    setProcessingFor(null);
  };

  const handleMarkPaid = (method: string, date: string) => {
    if (!markPaidTarget) return;
    persistPayouts(payouts.map((p) => p.id === markPaidTarget.id ? { ...p, status: "paid", paymentMethod: method, paidDate: date } : p));
    setMarkPaidTarget(null);
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    persistPayouts(payouts.filter((p) => p.id !== deleteTarget.id));
    setDeleteTarget(null);
  };

  const activeStaff = staffList.filter((s) => s.isActive);
  const afterHoursRules = resolveStaffRules(settingsStore.staffRules).afterHours;
  const salonTimezone = timezoneFromSettings(settingsStore as unknown as Record<string, unknown>);

  const stats = useMemo(() => {
    const pending = payouts.filter((p) => p.status === "pending");
    const monthStart = startOfMonth();
    const paidThisMonth = payouts.filter((p) => p.status === "paid" && (p.paidDate ?? "") >= monthStart);
    const allPaid = payouts.filter((p) => p.status === "paid");
    return {
      pendingCount: pending.length,
      pendingTotal: pending.reduce((s, p) => s + p.totalAmount, 0),
      paidThisMonth: paidThisMonth.reduce((s, p) => s + p.totalAmount, 0),
      allTimePaid: allPaid.reduce((s, p) => s + p.totalAmount, 0),
    };
  }, [payouts]);

  const filteredHistory = (historyFilter === "all" ? payouts : payouts.filter((p) => p.status === historyFilter))
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="dash-page dashboard-polish" style={{ background: "#ffffff", minHeight: "100vh", display: "flex", flexDirection: "column", gap: 20 }}>
      {processingFor && (
        <ProcessPayoutModal
          staff={processingFor}
          appointments={appointments}
          services={services}
          payouts={payouts}
          staffMembers={activeStaff}
          onClose={() => setProcessingFor(null)}
          onSave={handleAddPayout}
        />
      )}
      {finingFor && (
        <AddFineModal staff={finingFor.staff} since={finingFor.since} onClose={() => setFiningFor(null)}
          onSaved={(updated) => {
            setStaffList((list) => list.map((s) => s.id === updated.id ? updated : s));
            setFiningFor((f) => f && { ...f, staff: updated });
          }} />
      )}
      {rulesOpen && <StaffRulesModal onClose={() => setRulesOpen(false)} />}
      {markPaidTarget && (
        <MarkPaidModal payout={markPaidTarget} onClose={() => setMarkPaidTarget(null)} onConfirm={handleMarkPaid} />
      )}
      {deleteTarget && (
        <DeleteConfirmModal onConfirm={handleDelete} onCancel={() => setDeleteTarget(null)} />
      )}
      {viewingSlipFor && (
        <PayoutSlipPrint
          payout={viewingSlipFor}
          staffPhone={staffList.find((s) => s.id === viewingSlipFor.staffId)?.phone}
          salonName={settingsStore.salon.name as string}
          salonPhone={settingsStore.salon.phone as string}
          salonEmail={settingsStore.salon.email as string}
          salonAddress={settingsStore.salon.address as string}
          onClose={() => setViewingSlipFor(null)}
        />
      )}

      {/* ── Phones: pending hero, Pending/Paid tabs, one row per payout ── */}
      {(() => {
        const rows = payouts.filter((p) => p.status === mobileTab).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        const pendingStaff = new Set(payouts.filter((p) => p.status === "pending").map((p) => p.staffId)).size;
        const tints = [["#ede9fe", "#6d28d9"], ["#ccfbf1", "#0f766e"], ["#fce7f3", "#be185d"], ["#fef3c7", "#b45309"], ["#e0e7ff", "#4338ca"]];
        const basis = (p: Payout) =>
          p.payType === "commission" ? `${p.commissionRate ?? 0}% of ${fmt(p.revenueGenerated)}`
          : p.payType === "both" ? `${p.commissionRate ?? 0}% of ${fmt(p.revenueGenerated)} + salary`
          : p.payType === "daily" ? `${p.daysWorked ?? 0} days × ${fmt(p.dailyRate ?? 0)}`
          : "Fixed salary";
        return (
          <div className="mobile-only mobile-only-flex" style={{ flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <h1 className="m-h1">Payroll</h1>
              <button type="button" className="m-chip" onClick={() => setRulesOpen(true)}>Fines &amp; extra pay</button>
            </div>
            <div className="m-hero">
              <div style={{ fontSize: 14.5, opacity: 0.85 }}>Pending payouts · {pendingStaff} staff{activeSection !== "all" ? ` · ${activeSection}` : ""}</div>
              <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: "-0.03em", marginTop: 4 }}>{fmt(stats.pendingTotal)}</div>
              <div style={{ fontSize: 13.5, opacity: 0.8, marginTop: 4 }}>Paid this month {fmt(stats.paidThisMonth)}</div>
              {syncFailed && (
                <button type="button" onClick={retrySync} disabled={retryingSync} style={{ marginTop: 14, width: "100%", padding: "13px 0", borderRadius: 16, border: 0, background: "#fff", color: "#b91c1c", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>
                  {retryingSync ? "Retrying…" : "Not synced — tap to retry"}
                </button>
              )}
            </div>
            <div className="m-seg">
              {(["pending", "paid"] as const).map((t) => (
                <button key={t} type="button" className={mobileTab === t ? "is-active" : ""} onClick={() => setMobileTab(t)}>
                  {t === "pending" ? `Pending (${stats.pendingCount})` : "Paid"}
                </button>
              ))}
            </div>
            <div className="m-list">
              {rows.length === 0 ? (
                <div style={{ padding: "28px 18px", textAlign: "center", color: "#8b8b99", fontSize: 14 }}>
                  {mobileTab === "pending" ? "Nothing waiting to be paid. Process a payout from the staff list below." : "No paid payouts yet."}
                </div>
              ) : rows.map((p, i) => {
                const [bg, fg] = tints[i % tints.length];
                return (
                  <div key={p.id} className="m-row" onClick={() => setViewingSlipFor(p)}>
                    <span className="m-avatar" style={{ background: bg, color: fg }}>{p.staffName.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="m-ellipsis" style={{ display: "block", fontSize: 16, fontWeight: 700, color: "#111118" }}>{p.staffName}</span>
                      <span className="m-ellipsis" style={{ display: "block", fontSize: 13, color: "#6b7280", marginTop: 2 }}>
                        {mobileTab === "paid" && p.paidDate ? `Paid ${fmtDate(p.paidDate)}` : basis(p)}
                      </span>
                    </span>
                    <span style={{ fontSize: 16, fontWeight: 700, color: "#111118" }}>{Math.round(p.totalAmount).toLocaleString()}</span>
                    {p.status === "pending" && (
                      <button type="button" aria-label={`Mark ${p.staffName} as paid`} onClick={(e) => { e.stopPropagation(); setMarkPaidTarget(p); }}
                        style={{ width: 46, height: 46, borderRadius: 14, border: "1px solid #e5e5ec", background: "#fff", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}>
                        <Check size={20} color="#047857" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div style={{ fontSize: 13.5, color: "#6b7280" }}>Commissions update automatically from every checkout. Tap a row for the salary slip.</div>
          </div>
        );
      })()}

      <div className="desktop-only" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Header */}
      <PageTitle
        icon={<Wallet size={24} />}
        title="Payouts"
        subtitle={<>{activeStaff.length} staff on payroll · <span style={{ color: "var(--accent)", fontWeight: 700 }}>{stats.pendingCount} pending payouts</span>{activeSection !== "all" && <> · {activeSection} only</>}{syncFailed && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 3, marginLeft: 10, color: "#dc2626", fontWeight: 700 }}>
            <AlertCircle size={11} /> Not synced to server — saved on this device only
          </span>
        )}</>}
        right={<div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={() => setRulesOpen(true)}
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10, border: "1.5px solid #e8e8f0", background: "#fff", color: "#4a4a6a", fontSize: 12, fontWeight: 750, cursor: "pointer" }}>
            Fines &amp; extra pay
          </button>
          {syncFailed && (
          <button type="button" onClick={retrySync} disabled={retryingSync}
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10, border: "1.5px solid #dc2626", background: "#fff", color: "#dc2626", fontSize: 12, fontWeight: 750, cursor: retryingSync ? "default" : "pointer", opacity: retryingSync ? 0.6 : 1 }}>
            <RefreshCw size={14} /> {retryingSync ? "Retrying…" : "Retry Sync"}
          </button>
          )}
        </div>}
      />

      {/* Stats */}
      <div className="stats-grid-4" style={{ marginBottom: 4 }}>
        {[
          { label: "Pending Payouts", value: fmt(stats.pendingTotal), sub: `${stats.pendingCount} awaiting payment`, icon: <Clock size={18} />, color: "#d97706", bg: "rgba(217,119,6,0.08)" },
          { label: "Paid This Month", value: fmt(stats.paidThisMonth), icon: <CheckCircle2 size={18} />, color: "#059669", bg: "rgba(5,150,105,0.08)" },
          { label: "All-Time Paid",   value: fmt(stats.allTimePaid),   icon: <TrendingUp size={18} />, color: "#7C3AED", bg: "rgba(124,58,237,0.08)" },
          { label: "Staff on Payroll", value: activeStaff.length,       icon: <UsersIcon size={18} />, color: "#0284c7", bg: "rgba(2,132,199,0.08)" },
        ].map((stat, i) => (
          <div key={i} style={{ background: "#fff", borderRadius: 18, border: "1px solid rgba(226,223,235,.95)", boxShadow: "0 8px 28px rgba(38,25,75,.04)", padding: "20px", display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: stat.bg, color: stat.color, display: "flex", alignItems: "center", justifyContent: "center" }}>{stat.icon}</div>
            <div>
              <div style={{ fontSize: 11, color: "#9898b0", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em" }}>{stat.label}</div>
              <div style={{ fontSize: 20, fontWeight: 900, color: "#1a1a2e", marginTop: 6, letterSpacing: "-0.01em" }}>{stat.value}</div>
              {stat.sub && <div style={{ fontSize: 11, color: "#b0b0c8", marginTop: 2 }}>{stat.sub}</div>}
            </div>
          </div>
        ))}
      </div>
      </div>

      {/* Staff roster */}
      <div style={{ fontSize: 14, fontWeight: 800, color: "#1a1a2e" }}>Staff Payroll</div>
      {activeStaff.length === 0 ? (
        <div style={{ padding: "40px 0", textAlign: "center", color: "#b0b0c8" }}>
          <Wallet size={32} style={{ display: "block", margin: "0 auto 10px" }} />
          <div style={{ fontSize: 14, fontWeight: 700 }}>No active staff yet</div>
        </div>
      ) : (
        <div className="cards-grid-auto">
          {activeStaff.map((s) => {
            const payType = s.payType ?? "commission";
            const lastEnd = lastPayoutEnd(s.id, payouts);
            const periodStart = lastEnd ? addDays(lastEnd, 1) : startOfMonth();
            const revenue = revenueInPeriod(s, appointments, services, periodStart, todayStr(), invoices);
            const estAttendance = getAttendanceSummary(s.id, periodStart, todayStr(), undefined, leaveAllowanceFor(s), standardHoursFor(s), s);
            const estSalary = salaryAfterAttendance(s.baseSalary ?? 0, estAttendance).salary;
            const estDaily = Math.round((s.dailyRate ?? 0) * daysPaidFor(estAttendance));
            const estFuel = s.fuelAllowance ?? 0;
            const estUpsell = upsellIncentive(
              upsellInPeriod(s, invoices, appointments, services, periodStart, todayStr()).value,
              s.upsellCommissionRate,
            );
            const estFines = finesInPeriod(s.fines, periodStart, todayStr()).reduce((sum, f) => sum + f.amount, 0);
            const estLateWork = afterHoursRules.enabled
              ? afterHoursWork(s, appointments, services, invoices, periodStart, todayStr(), afterHoursRules.after, salonTimezone)
              : { count: 0, value: 0 };
            const estLateParticipants = afterHoursRules.enabled && afterHoursRules.mode === "fixed" && afterHoursRules.fixedAllocation === "shared"
              ? activeStaff.filter((member) => afterHoursWork(member, appointments, services, invoices, periodStart, todayStr(), afterHoursRules.after, salonTimezone).count > 0).length || 1
              : 1;
            const estAfterHours = afterHoursPay(estLateWork, afterHoursRules, estLateParticipants);
            const estimated = (payType === "commission" ? Math.round(revenue * (s.commissionRate ?? 0) / 100)
              : payType === "both" ? Math.round(revenue * (s.commissionRate ?? 0) / 100) + estSalary
              : payType === "daily" ? estDaily
              : estSalary) + estFuel + estUpsell + estAfterHours - estFines;
            return (
              <div key={s.id} style={{ background: "#fff", padding: "20px", display: "flex", flexDirection: "column", gap: 14, border: "1px solid #ebebf0", borderRadius: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 40, height: 40, borderRadius: "50%", background: s.color + "18", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, color: s.color, flexShrink: 0 }}>
                    {s.name.charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: "#1a1a2e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
                    <span style={{ fontSize: 10, fontWeight: 700, color: payType === "salary" ? "#0284c7" : "#7C3AED", background: payType === "salary" ? "#e0f2fe" : "#f5f3ff", padding: "2px 8px", borderRadius: 20 }}>
                      {payType === "commission" ? `${s.commissionRate ?? 0}% commission`
                        : payType === "both" ? `${s.commissionRate ?? 0}% + salary`
                        : payType === "daily" ? `${fmt(s.dailyRate ?? 0)} per day`
                        : "Fixed salary"}
                      {s.upsellCommissionRate ? ` · ${s.upsellCommissionRate}% upsell` : ""}
                    </span>
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #f8f8fc", paddingTop: 12 }}>
                  <div>
                    <div style={{ fontSize: 10, color: "#9898b0", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em" }}>Since Last Payout</div>
                    <div style={{ fontSize: 11, color: "#b0b0c8", marginTop: 2 }}>{fmtDate(periodStart)} – Today</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 10, color: "#9898b0", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em" }}>Est. Amount</div>
                    <div style={{ fontSize: 16, fontWeight: 900, color: "var(--accent)", marginTop: 2 }}>{fmt(estimated)}</div>
                    {estUpsell > 0 && (
                      <div style={{ fontSize: 10, color: "#b45309", fontWeight: 700, marginTop: 2 }}>incl. {fmt(estUpsell)} upsell</div>
                    )}
                    {estFines > 0 && (
                      <div style={{ fontSize: 10, color: "#dc2626", fontWeight: 700, marginTop: 2 }}>after {fmt(estFines)} fines</div>
                    )}
                    {estAfterHours > 0 && (
                      <div style={{ fontSize: 10, color: "#059669", fontWeight: 700, marginTop: 2 }}>incl. {fmt(estAfterHours)} after-hours</div>
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => setFiningFor({ staff: s, since: periodStart })} style={{ padding: "9px 14px", borderRadius: 10, border: "1.5px solid #fecaca", background: "#fff", color: "#dc2626", fontSize: 12, fontWeight: 750, cursor: "pointer" }}>
                    Fine
                  </button>
                  <button onClick={() => setProcessingFor(s)} style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 0", borderRadius: 10, border: "none", background: "var(--accent-gradient)", color: "#fff", fontSize: 12, fontWeight: 750, cursor: "pointer" }}>
                    <Banknote size={13} /> Process Payout
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Payout history (phones use the Pending/Paid list at the top) */}
      <div className="desktop-only" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: "#1a1a2e" }}>Payout History</div>
        <div className="filter-tabs" style={{ display: "flex", gap: 6, background: "#f4f4f9", border: "1px solid #e3e0eb", borderRadius: 12, padding: 4 }}>
          {(["all", "pending", "paid"] as const).map((f) => {
            const active = historyFilter === f;
            return (
              <button key={f} onClick={() => setHistoryFilter(f)}
                style={{ padding: "6px 14px", borderRadius: 9, border: "none", background: active ? "var(--accent-gradient)" : "transparent", color: active ? "#fff" : "#6b6b8a", fontSize: 12, fontWeight: 750, cursor: "pointer" }}>
                {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            );
          })}
        </div>
      </div>

      {filteredHistory.length === 0 ? (
        <div style={{ padding: "40px 0", textAlign: "center", color: "#b0b0c8" }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>No payouts recorded yet</div>
          <div style={{ fontSize: 13, marginTop: 6 }}>Process a payout from the staff roster above to get started</div>
        </div>
      ) : (
        <div style={{ overflowX: "auto", border: "1px solid #ebebf0", borderRadius: 16 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
            <thead>
              <tr style={{ background: "#fafafd" }}>
                {["Staff", "Period", "Type", "Base", "Adjustment", "Total", "Status", "Paid Date", ""].map((h) => (
                  <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontSize: 10, fontWeight: 700, color: "#9999b0", textTransform: "uppercase", letterSpacing: "0.07em", borderBottom: "1px solid #f0f0f8" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredHistory.map((p, i) => {
                const sm = STATUS_META[p.status];
                return (
                  <tr key={p.id} style={{ borderBottom: "1px solid #f8f8fc", background: i % 2 === 0 ? "#fff" : "#fafafd" }}>
                    <td style={{ padding: "10px 14px", fontSize: 13, fontWeight: 700, color: "#1d1d2f" }}>{p.staffName}</td>
                    <td style={{ padding: "10px 14px", fontSize: 12, color: "#6b6b8a", whiteSpace: "nowrap" }}>{fmtDate(p.periodStart)} – {fmtDate(p.periodEnd)}</td>
                    <td style={{ padding: "10px 14px", fontSize: 12, color: "#6b6b8a", textTransform: "capitalize" }}>{p.payType}</td>
                    <td style={{ padding: "10px 14px", fontSize: 13, color: "#1a1a2e" }}>{fmt(p.baseAmount)}</td>
                    <td style={{ padding: "10px 14px", fontSize: 13, color: p.adjustment >= 0 ? "#059669" : "#dc2626" }}>{p.adjustment !== 0 ? (p.adjustment > 0 ? "+" : "") + fmt(p.adjustment) : "—"}</td>
                    <td style={{ padding: "10px 14px", fontSize: 13, fontWeight: 800, color: "var(--accent)" }}>{fmt(p.totalAmount)}</td>
                    <td style={{ padding: "10px 14px" }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: sm.color, background: sm.bg, padding: "3px 9px", borderRadius: 20 }}>{sm.label}</span>
                    </td>
                    <td style={{ padding: "10px 14px", fontSize: 12, color: "#9898b0", whiteSpace: "nowrap" }}>{p.paidDate ? fmtDate(p.paidDate) : "—"}</td>
                    <td style={{ padding: "10px 14px" }}>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                        {p.status === "pending" && (
                          <button onClick={() => setMarkPaidTarget(p)} title="Mark as Paid"
                            style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid #d1fae5", background: "#ecfdf5", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                            <CheckCircle2 size={13} color="#059669" />
                          </button>
                        )}
                        <button onClick={() => setViewingSlipFor(p)} title="View Salary Slip"
                          style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid #EDE9FE", background: "#F5F3FF", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                          <FileDown size={13} color="#7C3AED" />
                        </button>
                        <button onClick={() => setDeleteTarget(p)} title="Delete"
                          style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid #fee2e2", background: "#fef2f2", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                          <Trash2 size={13} color="#dc2626" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </div>
  );
}
