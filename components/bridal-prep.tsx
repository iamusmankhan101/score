"use client";

/**
 * Bridal prep on a booking (lib/bridal.ts): the fields in the booking form, and
 * the checklist + edit on the booking's detail view.
 */

import { useState } from "react";
import { Check, Circle, Gem } from "lucide-react";
import { bridalChecklist } from "@/lib/bridal";
import type { BridalPrep } from "@/lib/types";

const input: React.CSSProperties = { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1.5px solid #e8e8f0", fontSize: 13, outline: "none", boxSizing: "border-box", background: "#fff" };
const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "#6b6b8a", display: "flex", flexDirection: "column", gap: 4 };

export function BridalPrepFields({ value, onChange }: { value: BridalPrep; onChange: (v: BridalPrep) => void }) {
  const set = (k: keyof BridalPrep, v: string | boolean) => onChange({ ...value, [k]: v === "" ? undefined : v });
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
      <label style={{ ...label, gridColumn: "1 / -1" }}>Venue
        <input value={value.venue ?? ""} onChange={(e) => set("venue", e.target.value)} placeholder="e.g. Pearl Continental, Lahore" style={input} />
      </label>
      <label style={label}>Reporting time
        <input type="time" value={value.reportingTime ?? ""} onChange={(e) => set("reportingTime", e.target.value)} style={input} />
      </label>
      <label style={label}>Trial date
        <input type="date" value={value.trialDate ?? ""} onChange={(e) => set("trialDate", e.target.value)} style={input} />
      </label>
      <label style={label}>Outfit
        <input value={value.outfit ?? ""} onChange={(e) => set("outfit", e.target.value)} placeholder="e.g. Red lehenga" style={input} />
      </label>
      <label style={label}>Jewellery
        <input value={value.jewelry ?? ""} onChange={(e) => set("jewelry", e.target.value)} placeholder="e.g. Bridal gold set" style={input} />
      </label>
      <label style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#4a4a6a", cursor: "pointer" }}>
        <input type="checkbox" checked={value.skincareReminders !== false} onChange={(e) => set("skincareReminders", e.target.checked)} style={{ accentColor: "#db2777" }} />
        WhatsApp skincare reminders 30, 15 and 7 days before (venue + time go automatically the day before)
      </label>
    </div>
  );
}

export function BridalChecklist({ bridal }: { bridal: BridalPrep }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {bridalChecklist(bridal).map((item) => (
        <div key={item.label} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          {item.done ? <Check size={15} color="#059669" style={{ marginTop: 1, flexShrink: 0 }} /> : <Circle size={15} color="#c8c8d8" style={{ marginTop: 1, flexShrink: 0 }} />}
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: item.done ? "#1a1a2e" : "#9898b0" }}>{item.label}</div>
            {item.detail && <div style={{ fontSize: 11, color: "#9898b0" }}>{item.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Detail view: checklist with Edit, or "Add bridal details". */
export function BridalPrepSection({ bridal, onSave }: { bridal?: BridalPrep; onSave: (b: BridalPrep | undefined) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<BridalPrep>(bridal ?? {});
  const btn: React.CSSProperties = { padding: "6px 12px", borderRadius: 8, border: "1px solid #fbcfe8", background: "#fff", color: "#db2777", fontSize: 12, fontWeight: 700, cursor: "pointer" };
  if (!bridal && !editing) {
    return <button type="button" onClick={() => { setDraft({}); setEditing(true); }} style={{ ...btn, alignSelf: "flex-start" }}><Gem size={12} style={{ verticalAlign: -1 }} /> Add bridal details</button>;
  }
  return (
    <div style={{ padding: "12px 14px", borderRadius: 12, background: "#fdf2f8", border: "1px solid #fbcfe8", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: "#db2777", textTransform: "uppercase", letterSpacing: "0.06em" }}><Gem size={12} style={{ verticalAlign: -1 }} /> Bridal prep</span>
        {!editing && <button type="button" onClick={() => { setDraft(bridal ?? {}); setEditing(true); }} style={btn}>Edit</button>}
      </div>
      {editing ? (
        <>
          <BridalPrepFields value={draft} onChange={setDraft} />
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => { onSave(draft); setEditing(false); }} style={{ ...btn, background: "#db2777", color: "#fff", border: "none" }}>Save</button>
            <button type="button" onClick={() => setEditing(false)} style={btn}>Cancel</button>
            {bridal && <button type="button" onClick={() => { onSave(undefined); setEditing(false); }} style={{ ...btn, marginLeft: "auto", color: "#9898b0", borderColor: "#e8e8f0" }}>Remove</button>}
          </div>
        </>
      ) : bridal && <BridalChecklist bridal={bridal} />}
    </div>
  );
}
