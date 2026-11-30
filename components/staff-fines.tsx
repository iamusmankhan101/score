"use client";

/**
 * Payouts → staff fines and the salon's fine list / after-hours pay rule
 * (lib/staff-rules.ts). Fines are saved on the staff record and taken off the
 * payout whose period covers their date.
 */

import { useState } from "react";
import { Trash2, X } from "lucide-react";
import { getStoredStaff, saveStaff } from "@/lib/storage";
import { settingsStore, saveSettings } from "@/lib/settings-store";
import { resolveStaffRules, type FineReason, type StaffFine, type StaffRules } from "@/lib/staff-rules";
import { fmtCurrency as fmt } from "@/lib/format";
import type { Staff } from "@/lib/types";

const inp: React.CSSProperties = { padding: "9px 12px", borderRadius: 8, border: "1px solid #e8e8f0", fontSize: 13, color: "#1a1a2e", outline: "none", width: "100%", boxSizing: "border-box", background: "#fff" };
const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "#9898b0", textTransform: "uppercase", letterSpacing: "0.06em" };
const today = () => new Date().toLocaleDateString("en-CA");

function Shell({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div onClick={onClose} className="modal-overlay" style={{ zIndex: 150 }}>
      <div onClick={(e) => e.stopPropagation()} className="modal-sheet" style={{ background: "#fff", borderRadius: 20, width: 440, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.2)" }}>
        <div style={{ padding: "20px 24px 14px", borderBottom: "1px solid #f0f0f8", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: "#1a1a2e" }}>{title}</div>
            {sub && <div style={{ fontSize: 12, color: "#9898b0", marginTop: 2 }}>{sub}</div>}
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", color: "#9898b0" }}><X size={18} /></button>
        </div>
        <div style={{ padding: "18px 24px 22px", display: "flex", flexDirection: "column", gap: 14 }}>{children}</div>
      </div>
    </div>
  );
}

/** Add a fine to one stylist, and see / remove the ones since `since`. */
export function AddFineModal({ staff, since, onClose, onSaved }: { staff: Staff; since: string; onClose: () => void; onSaved: (s: Staff) => void }) {
  const reasons = resolveStaffRules(settingsStore.staffRules).fineReasons;
  const [reason, setReason] = useState(reasons[0]?.label ?? "");
  const [amount, setAmount] = useState(String(reasons[0]?.amount || ""));
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const recent = (staff.fines ?? []).filter((f) => f.date >= since).sort((a, b) => b.date.localeCompare(a.date));

  function persist(fines: StaffFine[]) {
    const updated = { ...staff, fines };
    saveStaff(getStoredStaff().map((s) => s.id === staff.id ? updated : s));
    onSaved(updated);
  }
  const amt = Math.round(Number(amount) || 0);
  const canAdd = reason.trim() && amt > 0 && date;

  return (
    <Shell title="Add fine" sub={staff.name} onClose={onClose}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {reasons.map((r) => (
          <button key={r.label} type="button" onClick={() => { setReason(r.label); setAmount(r.amount ? String(r.amount) : ""); }}
            style={{ padding: "6px 10px", borderRadius: 20, fontSize: 12, fontWeight: 700, cursor: "pointer",
              border: `1.5px solid ${reason === r.label ? "#dc2626" : "#e8e8f0"}`, background: reason === r.label ? "#fef2f2" : "#fff", color: reason === r.label ? "#b91c1c" : "#4a4a6a" }}>
            {r.label}{r.amount ? ` · ${fmt(r.amount)}` : ""}
          </button>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>Reason</span>
          <input style={inp} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>Amount</span>
          <input style={inp} type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 100" /></label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>Date</span>
          <input style={inp} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>Note</span>
          <input style={inp} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></label>
      </div>
      <button type="button" disabled={!canAdd}
        onClick={() => { persist([...(staff.fines ?? []), { id: crypto.randomUUID(), date, amount: amt, reason: reason.trim(), ...(note.trim() ? { note: note.trim() } : {}) }]); setNote(""); }}
        style={{ padding: "11px 0", borderRadius: 10, border: "none", background: canAdd ? "#dc2626" : "#e8e8f0", color: canAdd ? "#fff" : "#b0b0c8", fontSize: 13, fontWeight: 700, cursor: canAdd ? "pointer" : "not-allowed" }}>
        Add fine{amt > 0 ? ` · ${fmt(amt)}` : ""}
      </button>
      <div style={{ fontSize: 11, color: "#9898b0" }}>Taken off automatically in the payout that covers this date.</div>

      {recent.length > 0 && (
        <div style={{ borderTop: "1px solid #f0f0f8", paddingTop: 12 }}>
          <div style={{ ...label, marginBottom: 8 }}>Since last payout · {fmt(recent.reduce((s, f) => s + f.amount, 0))}</div>
          {recent.map((f) => (
            <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", fontSize: 12, color: "#4a4a6a" }}>
              <span style={{ width: 76, color: "#9898b0" }}>{f.date}</span>
              <span style={{ flex: 1 }}>{f.reason}{f.note ? ` — ${f.note}` : ""}</span>
              <span style={{ fontWeight: 700, color: "#b91c1c" }}>{fmt(f.amount)}</span>
              <button type="button" aria-label="Remove fine" onClick={() => persist((staff.fines ?? []).filter((x) => x.id !== f.id))}
                style={{ border: "none", background: "none", color: "#c0c0d0", cursor: "pointer" }}><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}

/** The salon's fine list and after-hours pay rule. */
export function StaffRulesModal({ onClose }: { onClose: () => void }) {
  const [rules, setRules] = useState<StaffRules>(() => structuredClone(resolveStaffRules(settingsStore.staffRules)));
  const setReason = (i: number, patch: Partial<FineReason>) =>
    setRules((r) => ({ ...r, fineReasons: r.fineReasons.map((x, j) => j === i ? { ...x, ...patch } : x) }));
  const ah = rules.afterHours;
  const setAh = (patch: Partial<StaffRules["afterHours"]>) => setRules((r) => ({ ...r, afterHours: { ...r.afterHours, ...patch } }));

  async function save() {
    settingsStore.staffRules = { ...rules, fineReasons: rules.fineReasons.filter((x) => x.label.trim()) };
    await saveSettings();
    onClose();
  }

  return (
    <Shell title="Fines & extra pay" sub="Used when adding fines and processing payouts" onClose={onClose}>
      <div style={label}>Fine reasons</div>
      {rules.fineReasons.map((r, i) => (
        <div key={i} style={{ display: "flex", gap: 8 }}>
          <input style={inp} value={r.label} onChange={(e) => setReason(i, { label: e.target.value })} />
          <input style={{ ...inp, width: 110 }} type="number" min={0} value={r.amount || ""} placeholder="Ask" onChange={(e) => setReason(i, { amount: Math.max(0, Number(e.target.value) || 0) })} />
          <button type="button" aria-label="Remove reason" onClick={() => setRules((x) => ({ ...x, fineReasons: x.fineReasons.filter((_, j) => j !== i) }))}
            style={{ border: "none", background: "none", color: "#c0c0d0", cursor: "pointer" }}><Trash2 size={14} /></button>
        </div>
      ))}
      <button type="button" onClick={() => setRules((r) => ({ ...r, fineReasons: [...r.fineReasons, { label: "", amount: 100 }] }))}
        style={{ alignSelf: "flex-start", padding: "6px 12px", borderRadius: 8, border: "1px dashed #d8d8e8", background: "#fff", color: "#6b6b8a", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>+ Add reason</button>
      <div style={{ fontSize: 11, color: "#9898b0", marginTop: -6 }}>Leave the amount empty for one typed in each time (e.g. a refund recovered).</div>

      <div style={{ borderTop: "1px solid #f0f0f8", paddingTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: "#1a1a2e", cursor: "pointer" }}>
          <input type="checkbox" checked={ah.enabled} onChange={(e) => setAh({ enabled: e.target.checked })} style={{ accentColor: "#7C3AED" }} />
          Pay extra for client work after duty hours
        </label>
        {ah.enabled && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>Finished after</span>
              <input style={inp} type="time" value={ah.after} onChange={(e) => setAh({ after: e.target.value || "21:00" })} /></label>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>Pay as</span>
              <select style={inp} value={ah.mode} onChange={(e) => setAh({ mode: e.target.value as "percent" | "fixed" })}>
                <option value="percent">% of service</option><option value="fixed">Rs amount</option>
              </select></label>
            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>{ah.mode === "percent" ? "Percent" : "Amount"}</span>
              <input style={inp} type="number" min={0} value={ah.value || ""} onChange={(e) => setAh({ value: Math.max(0, Number(e.target.value) || 0) })} placeholder={ah.mode === "fixed" ? "e.g. 1000" : "e.g. 10"} /></label>
            {ah.mode === "fixed" && <label style={{ display: "flex", flexDirection: "column", gap: 6 }}><span style={label}>Fixed amount applies</span>
              <select style={inp} value={ah.fixedAllocation} onChange={(e) => setAh({ fixedAllocation: e.target.value as "shared" | "perService" })}>
                <option value="shared">Shared pool</option><option value="perService">Per service</option>
              </select></label>}
            <div style={{ gridColumn: "1 / -1", fontSize: 11, color: "#9898b0" }}>
              {ah.mode === "fixed" && ah.fixedAllocation === "shared"
                ? "The total pool is divided equally between staff who did after-hours work in this payout period. One eligible staff member receives the full amount."
                : "Counts bookings marked completed after this time, and walk-in sales rung up after it, for the stylist on them. Added to her payout."}
            </div>
          </div>
        )}
      </div>

      <button type="button" onClick={save} style={{ padding: "11px 0", borderRadius: 10, border: "none", background: "#7C3AED", color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Save</button>
    </Shell>
  );
}
