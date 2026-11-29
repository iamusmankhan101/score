"use client";

/**
 * Seasonal offers (lib/seasonal.ts) on the WhatsApp page: an offer message
 * with start/end dates, optionally only for clients who've had a service in
 * one category. The daily scan sends it out in safe daily batches.
 */

import { useMemo, useState } from "react";
import { PartyPopper, Plus, Trash2 } from "lucide-react";
import { settingsStore, saveSettings } from "@/lib/settings-store";
import { getStoredServices } from "@/lib/storage";
import type { SeasonalOffer } from "@/lib/seasonal";

const input: React.CSSProperties = { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1.5px solid #e8e8f0", fontSize: 13, outline: "none", boxSizing: "border-box", background: "#fff" };
const today = () => new Date().toLocaleDateString("en-CA");

export default function SeasonalOffersCard() {
  const [offers, setOffers] = useState<SeasonalOffer[]>(() => structuredClone(settingsStore.seasonalOffers ?? []));
  const [saved, setSaved] = useState(false);
  const categories = useMemo(() => [...new Set(getStoredServices().map((s) => s.category).filter(Boolean))] as string[], []);

  const update = (id: string, patch: Partial<SeasonalOffer>) => setOffers((list) => list.map((o) => o.id === id ? { ...o, ...patch } : o));
  async function save() {
    settingsStore.seasonalOffers = offers;
    await saveSettings();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }
  function add() {
    setOffers((list) => [...list, {
      id: "o" + Date.now().toString(36), name: "Eid offer", enabled: true, start: today(), end: today(), category: "",
      message: "Hi {{name}}! Eid Mubarak in advance 🌙 Book your Eid party makeup at {{salon_name}} this week and get 15% off. Reply here to book!",
    }]);
  }

  return (
    <div style={{ background: "#fff", border: "1px solid #fbcfe8", borderRadius: 18, padding: 20, boxShadow: "0 2px 12px rgba(0,0,0,0.05)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
        <div style={{ width: 34, height: 34, borderRadius: 10, background: "rgba(219,39,119,0.1)", display: "grid", placeItems: "center", flexShrink: 0 }}>
          <PartyPopper size={16} color="#db2777" />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 900, color: "#1d1d2f" }}>Seasonal Offers</div>
          <div style={{ fontSize: 11.5, color: "#9898b0" }}>Eid, wedding season… sent automatically between the dates, up to 30 clients a day, once each.</div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
        {offers.map((o) => (
          <div key={o.id} style={{ border: "1px solid #f0f0f8", borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 8, opacity: o.enabled ? 1 : 0.6 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input value={o.name} onChange={(e) => update(o.id, { name: e.target.value })} style={{ ...input, fontWeight: 700 }} />
              <label style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 700, color: "#4a4a6a", whiteSpace: "nowrap", cursor: "pointer" }}>
                <input type="checkbox" checked={o.enabled} onChange={(e) => update(o.id, { enabled: e.target.checked })} style={{ accentColor: "#db2777" }} /> On
              </label>
              <button type="button" aria-label="Delete offer" onClick={() => setOffers((list) => list.filter((x) => x.id !== o.id))}
                style={{ border: "none", background: "none", color: "#c0c0d0", cursor: "pointer", padding: 4 }}><Trash2 size={15} /></button>
            </div>
            <textarea value={o.message} onChange={(e) => update(o.id, { message: e.target.value })} rows={3} style={{ ...input, resize: "vertical", lineHeight: 1.5 }} />
            <div style={{ fontSize: 11, color: "#9898b0", marginTop: -4 }}>Use {"{{name}}"} and {"{{salon_name}}"}.</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#6b6b8a" }}>From
                <input type="date" value={o.start} onChange={(e) => update(o.id, { start: e.target.value })} style={{ ...input, marginTop: 4 }} />
              </label>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#6b6b8a" }}>Until
                <input type="date" value={o.end} min={o.start} onChange={(e) => update(o.id, { end: e.target.value })} style={{ ...input, marginTop: 4 }} />
              </label>
              <label style={{ fontSize: 11, fontWeight: 700, color: "#6b6b8a" }}>Send to
                <select value={o.category ?? ""} onChange={(e) => update(o.id, { category: e.target.value })} style={{ ...input, marginTop: 4 }}>
                  <option value="">All clients</option>
                  {categories.map((c) => <option key={c} value={c}>Had a {c} service</option>)}
                </select>
              </label>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" onClick={add} style={{ display: "flex", alignItems: "center", gap: 5, padding: "8px 12px", borderRadius: 9, border: "1px dashed #f9a8d4", background: "#fff", color: "#db2777", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
          <Plus size={13} /> Add offer
        </button>
        <button type="button" onClick={save} style={{ marginLeft: "auto", padding: "8px 16px", borderRadius: 9, border: "none", background: saved ? "#059669" : "#db2777", color: "#fff", fontSize: 12, fontWeight: 800, cursor: "pointer" }}>
          {saved ? "Saved ✓" : "Save offers"}
        </button>
      </div>
    </div>
  );
}
