"use client";

import { appointmentHasStaff } from "@/lib/appointment-staff";
import { useState, useEffect, useRef } from "react";
import { getStoredAppointments, getStoredStaff, getStoredServices } from "@/lib/storage";
import type { AppointmentStatus, Appointment, Staff, Service } from "@/lib/types";
import { ChevronLeft, ChevronRight, ChevronDown, X, Clock, User, Scissors, Tag, CalendarDays, MessageSquare, Plus } from "lucide-react";
import Link from "next/link";
import { salonHoursFor, minToTime } from "@/lib/salon-hours";
import { resendConfirmationWithNote } from "@/lib/whatsapp-scheduler";
import { fmtCurrency as fmt } from "@/lib/format";
import PageTitle from "@/components/page-title";
import { getActiveSection, inSection } from "@/lib/sections";

const HOURS  = Array.from({ length: 24 }, (_, i) => i);
const SLOT_H = 64;
const DAYS   = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const STATUS: Record<AppointmentStatus, { label: string; color: string; bg: string; dot: string }> = {
  booked:        { label: "Booked",      color: "#6366f1", bg: "#eef2ff", dot: "#6366f1" },
  confirmed:     { label: "Confirmed",   color: "#059669", bg: "#ecfdf5", dot: "#059669" },
  arrived:       { label: "Arrived",     color: "#9333EA", bg: "#f5f3ff", dot: "#9333EA" },
  "in-progress": { label: "In Progress", color: "#d97706", bg: "#fffbeb", dot: "#d97706" },
  completed:     { label: "Completed",   color: "#16a34a", bg: "#f0fdf4", dot: "#16a34a" },
  "no-show":     { label: "No Show",     color: "#dc2626", bg: "#fef2f2", dot: "#dc2626" },
  cancelled:     { label: "Cancelled",   color: "#6b7280", bg: "#f9fafb", dot: "#9ca3af" },
};

function parseDate(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function toStr(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function weekOf(anchor: Date): Date[] {
  const dow = (anchor.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(anchor); d.setDate(anchor.getDate() - dow + i); return d;
  });
}
function toMin(t: string) { const [h, m] = t.split(":").map(Number); return h * 60 + m; }
function fmtTime(t: string) {
  const [h, m] = t.split(":").map(Number);
  const ampm = h < 12 ? "am" : "pm";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")}${ampm}`;
}

/** Greedy side-by-side layout: appointments that overlap in time get their own lane. */
function layoutLanes(appts: Appointment[]): { appt: Appointment; lane: number; lanes: number }[] {
  const sorted = [...appts].sort((a, b) => toMin(a.startTime) - toMin(b.startTime));
  const laneEnd: number[] = [];          // last end-minute occupied per lane
  const placed = sorted.map((appt) => {
    const start = toMin(appt.startTime);
    let lane = laneEnd.findIndex((end) => end <= start);
    if (lane === -1) { lane = laneEnd.length; }
    laneEnd[lane] = toMin(appt.endTime);
    return { appt, lane };
  });
  const lanes = Math.max(laneEnd.length, 1);
  return placed.map((p) => ({ ...p, lanes }));
}

/* ── Appointment block ──────────────────────────────────────────────────────── */
function Block({ appt, onClick, staffList, lane = 0, lanes = 1, showStaff = false }: {
  appt: Appointment; onClick: () => void; staffList: Staff[];
  /** Column index / count used to fan out appointments that overlap in time. */
  lane?: number; lanes?: number;
  /** Name the staff member on the block itself — needed in week view, redundant in the day view where the column header already names them. */
  showStaff?: boolean;
}) {
  const top    = (toMin(appt.startTime) / 60) * SLOT_H;
  const height = Math.max(((toMin(appt.endTime) - toMin(appt.startTime)) / 60) * SLOT_H - 3, 24);
  const cfg    = STATUS[appt.status];
  const staff  = staffList.find((s) => s.id === appt.staffId);
  const accent = staff?.color ?? cfg.color;
  const laneW  = 100 / lanes;
  const staffName = staff?.name || appt.staffName || "Unassigned";
  // The staff row eats ~14px, so the service/time rows need correspondingly taller blocks.
  const nameRow   = showStaff ? 14 : 0;

  return (
    <div
      onClick={onClick}
      style={{
        position: "absolute", top, height,
        left:  `calc(${lane * laneW}% + 4px)`,
        width: `calc(${laneW}% - 8px)`,
        background: cfg.bg,
        borderRadius: 8,
        overflow: "hidden",
        cursor: "pointer",
        zIndex: 1,
        borderLeft: `4px solid ${accent}`,
        border: "1px solid rgba(226,223,235,0.4)",
        boxShadow: `0 2px 6px ${accent}15`,
        padding: "5px 8px",
        transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = "scale(1.02) translateY(-1px)";
        e.currentTarget.style.boxShadow = `0 6px 16px ${accent}33`;
        e.currentTarget.style.zIndex = "10";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = "scale(1) translateY(0)";
        e.currentTarget.style.boxShadow = `0 2px 6px ${accent}15`;
        e.currentTarget.style.zIndex = "1";
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
        <div style={{ width: 5, height: 5, borderRadius: "50%", background: accent, flexShrink: 0 }} />
        <div style={{ fontSize: 11, fontWeight: 800, color: "#1a1a2e", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", letterSpacing: "-0.01em" }}>
          {appt.clientName}
        </div>
      </div>
      {showStaff && (
        <div style={{ fontSize: 9, fontWeight: 800, color: accent, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 1, letterSpacing: "0.01em", paddingLeft: 9 }}>
          {staffName}
        </div>
      )}
      {height > 38 + nameRow && (
        <div style={{ fontSize: 10, color: "#5a5a75", fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>
          {appt.serviceNames[0]}
        </div>
      )}
      {height > 54 + nameRow && (
        <div style={{ fontSize: 9, color: "#8c8ca5", marginTop: 4, display: "flex", alignItems: "center", gap: 4, fontWeight: 600 }}>
          <Clock size={8} /> {fmtTime(appt.startTime)} – {fmtTime(appt.endTime)}
        </div>
      )}
    </div>
  );
}

/* ── Detail modal ───────────────────────────────────────────────────────────── */
function DetailModal({ appt, onClose, staffList, allServices }: {
  appt: Appointment; onClose: () => void; staffList: Staff[]; allServices: Service[];
}) {
  const cfg         = STATUS[appt.status];
  const staff       = staffList.find((s) => s.id === appt.staffId);
  const services    = allServices.filter((s) => appt.serviceIds.includes(s.id));
  const teamStaffIds = Array.from(new Set(services.filter((s) => s.multiStylist && s.assignedStaffIds.length >= 2).flatMap((s) => s.assignedStaffIds)));
  const teamStaff    = teamStaffIds.map((sid) => staffList.find((s) => s.id === sid)).filter((s): s is Staff => Boolean(s));
  const durationMin = toMin(appt.endTime) - toMin(appt.startTime);
  const accent      = staff?.color ?? cfg.color;
  const [confirmNote, setConfirmNote] = useState<{ tone: "sending" | "sent" | "info" | "error"; note: string } | null>(null);

  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(15,15,30,0.4)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, backdropFilter: "blur(4px)" }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: "#fff", borderRadius: 20, width: 420, maxWidth: "100%", maxHeight: "90vh", overflowY: "auto", overflowX: "hidden", boxShadow: "0 24px 64px rgba(0,0,0,0.18)", border: "1px solid rgba(226,223,235,0.6)" }}
      >
        {/* Coloured header */}
        <div style={{ background: `linear-gradient(135deg, ${accent}14 0%, ${accent}04 100%)`, padding: "24px 24px 20px", borderBottom: `1px solid ${accent}15`, position: "relative" }}>
          <button onClick={onClose} style={{ position: "absolute", top: 16, right: 16, background: "#fff", border: "none", cursor: "pointer", padding: 6, borderRadius: 8, display: "flex", boxShadow: "0 2px 8px rgba(0,0,0,0.08)" }} className="hover-bg-light">
            <X size={14} color="#6b6b8a" />
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 46, height: 46, borderRadius: 14, background: `${accent}20`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 850, color: accent, border: `1px solid ${accent}15` }}>
              {appt.clientName.charAt(0).toUpperCase()}
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 18, color: "#1a1a2e", letterSpacing: "-0.01em" }}>{appt.clientName}</div>
              <span style={{ fontSize: 10, fontWeight: 800, color: cfg.color, background: `${cfg.color}15`, padding: "3px 10px", borderRadius: 20, display: "inline-flex", alignItems: "center", gap: 4, marginTop: 6, textTransform: "uppercase", letterSpacing: "0.03em" }}>
                <span style={{ width: 4, height: 4, borderRadius: "50%", background: cfg.color }} />
                {cfg.label}
              </span>
            </div>
          </div>
        </div>

        {/* Resend the booking confirmation on WhatsApp */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "12px 24px 0" }}>
          <button type="button" disabled={confirmNote?.tone === "sending"}
            onClick={async () => {
              setConfirmNote({ tone: "sending", note: "" });
              const { tone, note } = await resendConfirmationWithNote(appt);
              setConfirmNote({ tone, note });
            }}
            style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 14px", borderRadius: 9, border: "1px solid #ddd6fe", background: "#f5f3ff", color: "#7C3AED", fontSize: 12, fontWeight: 700, cursor: "pointer", opacity: confirmNote?.tone === "sending" ? 0.6 : 1 }}>
            <MessageSquare size={13} /> {confirmNote?.tone === "sending" ? "Sending…" : "Send Confirmation"}
          </button>
          {confirmNote && confirmNote.tone !== "sending" && (
            <span style={{ fontSize: 11, fontWeight: 600, color: confirmNote.tone === "error" ? "#dc2626" : confirmNote.tone === "info" ? "#9898b0" : "#059669" }}>{confirmNote.note}</span>
          )}
        </div>

        {/* Body */}
        <div style={{ padding: "22px 24px", display: "flex", flexDirection: "column", gap: 18 }}>
          <InfoRow icon={<Clock size={14} />} label="Time">
            <strong style={{ color: "#1a1a2e", fontWeight: 750 }}>{fmtTime(appt.startTime)} – {fmtTime(appt.endTime)}</strong>
            <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 700, color: "var(--accent)", background: "rgba(124, 58, 237, 0.06)", padding: "2px 8px", borderRadius: 20 }}>{durationMin} min</span>
          </InfoRow>

          <InfoRow icon={<User size={14} />} label={teamStaff.length >= 2 ? "Stylist Team" : "Stylist"}>
            {teamStaff.length >= 2 ? (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                {teamStaff.map((s) => (
                  <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, color: "#1a1a2e" }}>
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: s.color, display: "inline-block", border: "1.5px solid rgba(255,255,255,0.8)", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }} />
                    {s.name}
                  </span>
                ))}
                <span style={{ fontSize: 9, fontWeight: 800, textTransform: "uppercase", color: "#7C3AED", background: "#F5F3FF", padding: "2px 7px", borderRadius: 20, letterSpacing: "0.04em" }}>Team</span>
              </div>
            ) : (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, color: "#1a1a2e" }}>
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: staff?.color ?? "#ccc", display: "inline-block", border: "1.5px solid rgba(255,255,255,0.8)", boxShadow: "0 1px 3px rgba(0,0,0,0.1)" }} />
                {appt.staffName || "—"}
              </span>
            )}
          </InfoRow>

          <InfoRow icon={<Scissors size={14} />} label="Services">
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {services.length > 0 ? services.map((sv) => (
                <div key={sv.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 13, color: "#1a1a2e", fontWeight: 550 }}>{sv.name}</span>
                  <span style={{ fontSize: 13, color: "var(--accent)", fontWeight: 800 }}>{fmt(sv.price)}</span>
                </div>
              )) : (
                <span style={{ color: "#9898b0", fontSize: 13 }}>{appt.serviceNames.join(", ") || "—"}</span>
              )}
            </div>
          </InfoRow>

          <InfoRow icon={<Tag size={14} />} label="Source">
            <span style={{ textTransform: "capitalize", background: "#f4f4f8", padding: "3px 10px", borderRadius: 20, fontSize: 11, fontWeight: 750, color: "#5a5a75" }}>{appt.source}</span>
          </InfoRow>

          {appt.notes && (
            <InfoRow icon={<CalendarDays size={14} />} label="Notes">
              <span style={{ color: "#5a5a7a", lineHeight: 1.5 }}>{appt.notes}</span>
            </InfoRow>
          )}

          <div style={{ background: "linear-gradient(135deg, rgba(124, 58, 237, 0.08) 0%, rgba(147, 51, 234, 0.03) 100%)", borderRadius: 14, padding: "16px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", border: "1px solid rgba(124, 58, 237, 0.08)", marginTop: 4 }}>
            <span style={{ fontSize: 13, color: "#6b6b8a", fontWeight: 700 }}>Total</span>
            <span style={{ fontSize: 20, fontWeight: 900, color: "var(--accent)" }}>{fmt(appt.totalAmount)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
      <div style={{ marginTop: 2, color: "#9898b0" }}>{icon}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 10, fontWeight: 800, color: "#9898b0", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 4 }}>{label}</div>
        <div style={{ fontSize: 13, color: "#1a1a2e" }}>{children}</div>
      </div>
    </div>
  );
}

/* ── Phone day grid: one column per stylist, status-coloured blocks, free gaps ── */
const GRID_H = 76; // px per hour
const BLOCK_TONE: Partial<Record<AppointmentStatus, { bg: string; title: string; dot: string }>> = {
  completed:     { bg: "#f1f1f4", title: "#2b2b38", dot: "#9ca3af" },
  "in-progress": { bg: "#e7f8f0", title: "#065f46", dot: "#047857" },
  arrived:       { bg: "#e7f8f0", title: "#065f46", dot: "#047857" },
  confirmed:     { bg: "#efeaff", title: "#4c1d95", dot: "#7c3aed" },
  booked:        { bg: "#fef7e0", title: "#92400e", dot: "#d97706" },
  "no-show":     { bg: "#fef2f2", title: "#991b1b", dot: "#dc2626" },
};
const GRID_TINTS = [["#ede9fe", "#6d28d9"], ["#ccfbf1", "#0f766e"], ["#fce7f3", "#be185d"], ["#fef3c7", "#b45309"], ["#e0e7ff", "#4338ca"]];
const shortTime = (m: number) => { const h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")}`; };
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 || h === 24 ? "AM" : "PM"}`;

function MobileDayGrid({ day, today, nowMin, appts, staff, onSelect }: {
  day: string; today: string; nowMin: number; appts: Appointment[]; staff: Staff[]; onSelect: (a: Appointment) => void;
}) {
  if (!day) return null;
  const live = appts.filter((a) => a.status !== "cancelled" && a.startTime && a.endTime);
  const hours = salonHoursFor(day);
  // Opening hours, stretched to fit any booking outside them, whole hours only.
  const fromMin = Math.floor(Math.min(hours.from, ...live.map((a) => toMin(a.startTime))) / 60) * 60;
  const toMinute = Math.ceil(Math.max(hours.to, ...live.map((a) => toMin(a.endTime))) / 60) * 60;
  const openMinutes = hours.open ? hours.to - hours.from : 0;
  const top = (m: number) => ((m - fromMin) / 60) * GRID_H;
  const height = ((toMinute - fromMin) / 60) * GRID_H;

  const unassigned = live.filter((a) => !staff.some((s) => appointmentHasStaff(a, s.id)));
  const columns = [
    ...staff.map((s) => ({ id: s.id, name: s.name, appts: live.filter((a) => appointmentHasStaff(a, s.id)) })),
    ...(unassigned.length ? [{ id: "", name: "Unassigned", appts: unassigned }] : []),
  ];
  if (columns.length === 0) {
    return <div className="m-card" style={{ padding: "40px 20px", textAlign: "center", color: "#8b8b99", fontSize: 14 }}>Add team members in Staff to see their columns here.</div>;
  }

  // Free gaps of 30+ min from now (or opening) to closing, per stylist.
  const freeFrom = day < today ? Infinity : day === today ? Math.max(hours.from, Math.ceil(nowMin / 15) * 15) : hours.from;
  const freeGaps = (list: Appointment[]) => {
    if (!hours.open) return [];
    const busy = list.filter((a) => a.status !== "no-show").map((a) => [toMin(a.startTime), toMin(a.endTime)]).sort((x, y) => x[0] - y[0]);
    const gaps: [number, number][] = [];
    let cursor = freeFrom;
    for (const [s, e] of [...busy, [hours.to, hours.to]]) {
      if (s - cursor >= 30) gaps.push([cursor, s]);
      cursor = Math.max(cursor, e);
    }
    return gaps;
  };

  const colW = columns.length <= 3 ? `minmax(0, 1fr)` : "112px";
  const cols = `48px repeat(${columns.length}, ${colW})`;
  const showNow = day === today && nowMin >= fromMin && nowMin <= toMinute;

  return (
    <>
      <div style={{ overflowX: "auto", margin: "0 -18px", padding: "0 18px" }}>
        <div style={{ minWidth: columns.length <= 3 ? undefined : 48 + columns.length * 112 }}>
          {/* Stylist header */}
          <div style={{ display: "grid", gridTemplateColumns: cols, alignItems: "center", marginBottom: 12 }}>
            <div />
            {columns.map((c, i) => {
              const [bg, fg] = c.id ? GRID_TINTS[i % GRID_TINTS.length] : ["#f1f1f4", "#6b7280"];
              const booked = c.appts.filter((a) => a.status !== "no-show").reduce((sum, a) => sum + toMin(a.endTime) - toMin(a.startTime), 0);
              return (
                <div key={c.id || "unassigned"} style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0, padding: "0 4px" }}>
                  <span style={{ width: 34, height: 34, borderRadius: "50%", background: bg, color: fg, display: "grid", placeItems: "center", fontSize: 11.5, fontWeight: 700, flexShrink: 0 }}>
                    {c.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span className="m-ellipsis" style={{ display: "block", fontSize: 14, fontWeight: 700, color: "#111118" }}>{c.name.split(" ")[0]}</span>
                    <span className="m-ellipsis" style={{ display: "block", fontSize: 11.5, color: "#6b7280" }}>
                      {openMinutes > 0 && c.id ? `${Math.min(100, Math.round((booked / openMinutes) * 100))}% booked` : `${c.appts.length} booked`}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>

          {/* Time grid */}
          <div className="m-card" style={{ position: "relative", padding: "10px 0", overflow: "hidden" }}>
            <div style={{ display: "grid", gridTemplateColumns: cols, position: "relative", height }}>
              <div style={{ position: "relative" }}>
                {Array.from({ length: (toMinute - fromMin) / 60 }, (_, i) => (
                  <span key={i} style={{ position: "absolute", top: i * GRID_H - 2, right: 6, fontSize: 12, fontWeight: 600, color: "#6b7280", whiteSpace: "nowrap" }}>
                    {hourLabel(fromMin / 60 + i)}
                  </span>
                ))}
              </div>
              {columns.map((c, ci) => (
                <div key={c.id || "unassigned"} style={{
                  position: "relative", borderLeft: "1px solid #f0f0f4",
                  backgroundImage: `repeating-linear-gradient(to bottom, #f0f0f4 0 1px, transparent 1px ${GRID_H}px)`,
                }}>
                  {layoutLanes(c.appts).map(({ appt, lane, lanes }) => {
                    const tone = BLOCK_TONE[appt.status] ?? BLOCK_TONE.completed!;
                    const s = toMin(appt.startTime), e = toMin(appt.endTime);
                    return (
                      <button key={appt.id} type="button" onClick={() => onSelect(appt)} style={{
                        position: "absolute", top: top(s) + 2, height: Math.max(top(e) - top(s) - 4, 30),
                        left: `calc(${(lane * 100) / lanes}% + 4px)`, width: `calc(${100 / lanes}% - 8px)`,
                        background: tone.bg, borderRadius: 14, border: 0, padding: "7px 8px", textAlign: "left",
                        overflow: "hidden", cursor: "pointer", zIndex: 1,
                      }}>
                        <span className="m-ellipsis" style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5, fontWeight: 700, color: "#4b4b5c" }}>
                          <span style={{ width: 7, height: 7, borderRadius: "50%", background: tone.dot, flexShrink: 0 }} />
                          {shortTime(s)}–{shortTime(e)}
                        </span>
                        <span className="m-ellipsis" style={{ display: "block", fontSize: 14, fontWeight: 700, color: tone.title, marginTop: 2 }}>{appt.clientName}</span>
                        <span className="m-ellipsis" style={{ display: "block", fontSize: 12.5, color: "#4b4b5c", marginTop: 1 }}>{appt.serviceNames.join(", ")}</span>
                      </button>
                    );
                  })}
                  {c.id && freeGaps(c.appts).map(([start, end]) => (
                    <Link key={start} href={`/dashboard/appointments?book=1&date=${day}&staff=${c.id}&time=${minToTime(start)}`} style={{
                      position: "absolute", top: top(start) + 3, height: top(Math.min(end, start + 60)) - top(start) - 6, left: 5, right: 5,
                      border: "1.5px dashed #c4b5fd", borderRadius: 14, display: "flex", alignItems: "center", justifyContent: "center", gap: 4,
                      color: "#7C3AED", fontSize: 14, fontWeight: 700, textDecoration: "none", background: "#fff",
                    }}>
                      <Plus size={15} /> Free
                    </Link>
                  ))}
                  {showNow && ci === 0 && (
                    <span style={{ position: "absolute", top: top(nowMin) - 11, left: -46, zIndex: 3, background: "#dc2626", color: "#fff", fontSize: 11.5, fontWeight: 700, borderRadius: 8, padding: "3px 6px" }}>
                      {shortTime(nowMin)}
                    </span>
                  )}
                </div>
              ))}
              {showNow && <div style={{ position: "absolute", left: 48, right: 0, top: top(nowMin), height: 2, background: "#dc2626", zIndex: 2, pointerEvents: "none" }} />}
            </div>
          </div>
        </div>
      </div>
      {!hours.open && <div style={{ fontSize: 13, color: "#8b8b99", textAlign: "center" }}>The salon is closed on this day.</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 18px" }}>
        {([["Done", "#9ca3af"], ["In chair", "#047857"], ["Confirmed", "#7c3aed"], ["Booked", "#d97706"]] as const).map(([label, dot]) => (
          <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 14, color: "#4b4b5c" }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: dot }} /> {label}
          </span>
        ))}
      </div>
    </>
  );
}

/* ── Main page ──────────────────────────────────────────────────────────────── */
export default function CalendarPage() {
  const [anchor, setAnchor]           = useState<Date>(() => new Date());
  const [selected, setSelected]       = useState<Appointment | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [staffList, setStaffList]     = useState<Staff[]>([]);
  const [services, setServices]       = useState<Service[]>([]);
  const [today, setToday]             = useState("");
  const [nowMin, setNowMin]           = useState(0);
  const [mobileDay, setMobileDay]     = useState(""); // YYYY-MM-DD — single-day agenda view on mobile, navigated independently of the desktop week grid
  const [view, setView]               = useState<"week" | "day">("day"); // "day" = one column per staff member
  const [dayDate, setDayDate]         = useState(""); // YYYY-MM-DD — the day shown in the staff-column view
  const [staffFilter, setStaffFilter] = useState("all"); // staff id, or "all"
  const [mobileMode, setMobileMode]   = useState<"day" | "list">("day"); // phones: staff-column grid, or the agenda list
  const scrollRef                     = useRef<HTMLDivElement>(null);
  const activeSection = getActiveSection();

  useEffect(() => {
    const todayStr = new Date().toLocaleDateString("en-CA");
    setToday(todayStr);
    setAnchor(parseDate(todayStr));
    setMobileDay(todayStr);
    setDayDate(todayStr);
    // Strict-locked to the active dashboard section, same rule as
    // Appointments/Staff/Services — this is effectively a second view of the
    // same appointment data.
    setAppointments(getStoredAppointments().filter(a => inSection(a, activeSection)));
    setStaffList(getStoredStaff().filter(s => inSection(s, activeSection)));
    setServices(getStoredServices().filter(sv => inSection(sv, activeSection)));

    const tick = () => {
      const n = new Date();
      setNowMin(n.getHours() * 60 + n.getMinutes());
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);

  // Scroll to current time on load
  useEffect(() => {
    if (scrollRef.current && nowMin > 0) {
      const px = (nowMin / 60) * SLOT_H - 120;
      scrollRef.current.scrollTop = Math.max(0, px);
    }
  }, [nowMin, view]);

  const week      = weekOf(anchor);
  const shiftDay  = (delta: number) => { const d = dayDate ? parseDate(dayDate) : new Date(); d.setDate(d.getDate() + delta); setDayDate(toStr(d)); };
  const prev      = () => { if (view === "day") return shiftDay(-1); const d = new Date(anchor); d.setDate(d.getDate() - 7); setAnchor(d); };
  const next      = () => { if (view === "day") return shiftDay(1);  const d = new Date(anchor); d.setDate(d.getDate() + 7); setAnchor(d); };

  // Staff-column day view
  const dayStaff     = staffList.filter((s) => s.isActive !== false && (staffFilter === "all" || s.id === staffFilter));
  const dayAppts     = appointments.filter((a) => a.date === dayDate);
  const unassigned   = dayAppts.filter((a) => !dayStaff.some((s) => appointmentHasStaff(a, s.id)));
  const dayLabel     = dayDate
    ? parseDate(dayDate).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", year: "numeric" })
    : "";
  const isTodayView  = dayDate === today;

  // One column per staff member, plus an "Unassigned" column when a booking has no
  // (or a no-longer-active) staff member attached, so nothing silently disappears.
  const columns: { id: string; name: string; color: string; appts: Appointment[]; count: number }[] = [
    ...dayStaff.map((st) => {
      // A multi-stylist booking blocks time in each of its stylists' columns.
      const appts = dayAppts.filter((a) => appointmentHasStaff(a, st.id));
      return { id: st.id, name: st.name, color: st.color || "#7c3aed", appts, count: appts.length };
    }),
    ...(staffFilter === "all" && unassigned.length > 0
      ? [{ id: "__unassigned", name: "Unassigned", color: "#9898b0", appts: unassigned, count: unassigned.length }]
      : []),
  ];
  const staffCols = `64px repeat(${Math.max(columns.length, 1)}, minmax(150px, 1fr))`;

  const weekStart = week[0].toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const weekEnd   = week[6].toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const isThisWeek = week.some((d) => toStr(d) === today);

  const nowTop = (nowMin / 60) * SLOT_H;

  // Mobile single-day agenda — independent of the desktop week grid's anchor
  const mobileDayDate  = mobileDay ? parseDate(mobileDay) : new Date();
  const mobileWeek     = weekOf(mobileDayDate);
  const mobileDayLabel = mobileDayDate.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const mobileDayAppts = appointments
    .filter((a) => a.date === mobileDay && (staffFilter === "all" || appointmentHasStaff(a, staffFilter)))
    .sort((a, b) => toMin(a.startTime) - toMin(b.startTime));

  return (
    <div className="dash-page dashboard-polish" style={{ background: "#ffffff", minHeight: "100vh", display: "flex", flexDirection: "column", gap: 20 }}>

      {selected && <DetailModal appt={selected} onClose={() => setSelected(null)} staffList={staffList} allServices={services} />}


      {/* ── Header ── */}
      <div className="dashboard-topbar page-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <PageTitle icon={<CalendarDays size={24} />} title="Calendar" subtitle={`${view === "day" ? dayLabel : `${weekStart} – ${weekEnd}`}${activeSection === "all" ? "" : ` · ${activeSection} only`}`} />

        {/* Desktop-only: phones have their own day strip and staff filter below. */}
        <div className="desktop-only" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap", gap: 10, marginLeft: "auto" }}>
          {/* Staff filter — narrows the day view down to a single team member */}
          {view === "day" && (
            <select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="desktop-only"
              style={{
                padding: "8px 12px", borderRadius: 10, border: "1.5px solid #e3e0eb",
                background: "#fff", fontSize: 13, fontWeight: 700, color: "#6b6b8a", cursor: "pointer", maxWidth: 200,
              }}
            >
              <option value="all">All Staff</option>
              {staffList.filter((s) => s.isActive !== false).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          )}

          {/* Day (staff columns) / Week toggle */}
          <div className="desktop-only" style={{ display: "flex", border: "1.5px solid #e3e0eb", borderRadius: 10, overflow: "hidden", background: "#fff" }}>
            {(["day", "week"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                style={{
                  padding: "8px 16px", border: "none", cursor: "pointer",
                  fontSize: 13, fontWeight: 750, textTransform: "capitalize",
                  background: view === v ? "var(--accent-gradient)" : "transparent",
                  color: view === v ? "#fff" : "#6b6b8a",
                  transition: "all 0.18s ease",
                }}
                className={view !== v ? "hover-bg-light" : ""}
              >
                {v}
              </button>
            ))}
          </div>

          <button
            onClick={() => { setAnchor(parseDate(today)); setDayDate(today); }}
            style={{
              padding: "8px 18px", borderRadius: 10,
              border: (view === "day" ? isTodayView : isThisWeek) ? "none" : "1.5px solid #e3e0eb",
              background: (view === "day" ? isTodayView : isThisWeek) ? "var(--accent-gradient)" : "#fff",
              fontSize: 13, fontWeight: 750,
              color: (view === "day" ? isTodayView : isThisWeek) ? "#fff" : "#6b6b8a",
              boxShadow: (view === "day" ? isTodayView : isThisWeek) ? "0 4px 12px var(--accent-glow)" : "none",
              cursor: "pointer", transition: "all 0.18s ease",
            }}
            className={!(view === "day" ? isTodayView : isThisWeek) ? "hover-bg-light" : ""}
          >
            Today
          </button>
          <div style={{ display: "flex", border: "1.5px solid #e3e0eb", borderRadius: 10, overflow: "hidden", background: "#fff" }}>
            <button onClick={prev} style={{ width: 36, height: 36, border: "none", background: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#6b6b8a" }} className="hover-bg-light">
              <ChevronLeft size={16} />
            </button>
            <div style={{ width: 1, background: "#e3e0eb" }} />
            <button onClick={next} style={{ width: 36, height: 36, border: "none", background: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#6b6b8a" }} className="hover-bg-light">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* ── Calendar card (desktop day grid — one column per staff member) ── */}
      {view === "day" && (
      <div className="desktop-only cal-scroll-wrap" style={{ background: "#fff", borderRadius: 20, border: "1px solid rgba(226,223,235,.95)", overflow: "hidden", flex: 1, display: "flex", flexDirection: "column", boxShadow: "0 8px 28px rgba(38,25,75,.04)" }}>
        {dayStaff.length === 0 ? (
          <div style={{ padding: "64px 20px", textAlign: "center", color: "#b0b0c8", fontSize: 14 }}>
            No active staff to show. Add team members in Staff to see their columns here.
          </div>
        ) : (
        <div style={{ overflowX: "auto" }}>
          <div style={{ minWidth: 64 + columns.length * 150 }}>

            {/* Staff name header row */}
            <div style={{ display: "grid", gridTemplateColumns: staffCols, borderBottom: "1.5px solid #f0f0f8", background: "#fff" }}>
              <div style={{ borderRight: "1px solid #f0f0f8" }} />
              {columns.map((col, i) => (
                <div key={col.id} style={{
                  padding: "14px 8px 12px",
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
                  borderRight: i < columns.length - 1 ? "1px solid #f0f0f8" : "none",
                  borderTop: `3px solid ${col.color}`,
                }}>
                  <div style={{
                    width: 30, height: 30, borderRadius: "50%",
                    background: col.color, color: "#fff",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 11, fontWeight: 850, letterSpacing: "-0.02em",
                    boxShadow: `0 3px 8px ${col.color}40`,
                  }}>
                    {col.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: "#1a1a2e", letterSpacing: "-0.01em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>
                    {col.name}
                  </div>
                  <div style={{ fontSize: 9, fontWeight: 800, color: "#9898b0", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    {col.count} {col.count === 1 ? "appt" : "appts"}
                  </div>
                </div>
              ))}
            </div>

            {/* Scrollable time grid */}
            <div ref={scrollRef} style={{ overflowY: "auto", maxHeight: "calc(100vh - 300px)" }} className="cal-scroll-inner">
              <div style={{ display: "grid", gridTemplateColumns: staffCols }}>

                {/* Hour labels */}
                <div style={{ borderRight: "1px solid #f0f0f8", background: "#faf9fd" }}>
                  {HOURS.map((h) => (
                    <div key={h} style={{ height: SLOT_H, display: "flex", alignItems: "flex-start", justifyContent: "flex-end", paddingRight: 12, paddingTop: 6 }}>
                      <span style={{ fontSize: 9, color: "#b0b0c8", fontWeight: 750, textTransform: "uppercase", letterSpacing: "0.02em", lineHeight: 1 }}>
                        {h === 0 ? "12 am" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`}
                      </span>
                    </div>
                  ))}
                </div>

                {/* One column per staff member */}
                {columns.map((col, ci) => (
                  <div key={col.id} style={{
                    position: "relative",
                    borderRight: ci < columns.length - 1 ? "1px solid #f0f0f8" : "none",
                  }}>
                    {HOURS.map((h) => (
                      <div key={h} style={{ height: SLOT_H, borderBottom: h % 2 === 0 ? "1px solid #f0f0f8" : "1px dashed #f5f3f9" }} />
                    ))}

                    {/* Current time indicator */}
                    {isTodayView && (
                      <div style={{ position: "absolute", top: nowTop, left: 0, right: 0, zIndex: 5, pointerEvents: "none" }}>
                        <div style={{ position: "relative", height: 2, background: "#ef4444" }}>
                          {ci === 0 && <div style={{ position: "absolute", left: -4, top: "50%", transform: "translateY(-50%)", width: 8, height: 8, borderRadius: "50%", background: "#ef4444", boxShadow: "0 0 8px rgba(239,68,68,0.5)" }} />}
                        </div>
                      </div>
                    )}

                    {/* Appointment blocks, fanned out when they overlap */}
                    <div style={{ position: "absolute", inset: 0 }}>
                      {layoutLanes(col.appts).map(({ appt, lane, lanes }) => (
                        <Block key={appt.id} appt={appt} onClick={() => setSelected(appt)} staffList={staffList} lane={lane} lanes={lanes} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        )}
      </div>
      )}

      {/* ── Calendar card (desktop week grid) ── */}
      {view === "week" && (
      <div className="desktop-only cal-scroll-wrap" style={{ background: "#fff", borderRadius: 20, border: "1px solid rgba(226,223,235,.95)", overflow: "hidden", flex: 1, display: "flex", flexDirection: "column", boxShadow: "0 8px 28px rgba(38,25,75,.04)" }}>

        {/* Day header row */}
        <div style={{ display: "grid", gridTemplateColumns: "64px repeat(7, 1fr)", borderBottom: "1.5px solid #f0f0f8", background: "#fff" }}>
          <div style={{ borderRight: "1px solid #f0f0f8" }} />
          {week.map((d, i) => {
            const ds      = toStr(d);
            const isToday = ds === today;
            const isWknd  = i >= 5;
            return (
              <div key={ds} style={{
                padding: "16px 8px 14px",
                textAlign: "center",
                borderRight: i < 6 ? "1px solid #f0f0f8" : "none",
                background: isToday ? "rgba(124, 58, 237, 0.02)" : isWknd ? "#fafafa" : "transparent",
              }}>
                <div style={{ fontSize: 10, fontWeight: 800, color: isToday ? "var(--accent)" : isWknd ? "#a0a0b8" : "#9898b0", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                  {DAYS[i]}
                </div>
                <div style={{
                  fontSize: 18, fontWeight: 850,
                  color: isToday ? "#fff" : isWknd ? "#9898b0" : "#1a1a2e",
                  width: 36, height: 36, borderRadius: "50%",
                  background: isToday ? "var(--accent-gradient)" : "transparent",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  margin: "8px auto 0",
                  boxShadow: isToday ? "0 6px 16px var(--accent-glow)" : "none",
                }}>
                  {d.getDate()}
                </div>
              </div>
            );
          })}
        </div>

        {/* Scrollable time grid */}
        <div ref={scrollRef} style={{ overflowY: "auto", flex: 1, maxHeight: "calc(100vh - 270px)" }} className="cal-scroll-inner">
          <div style={{ display: "grid", gridTemplateColumns: "64px repeat(7, 1fr)" }} className="cal-grid-inner">

            {/* Hour labels */}
            <div style={{ borderRight: "1px solid #f0f0f8", background: "#faf9fd" }}>
              {HOURS.map((h) => (
                <div key={h} style={{ height: SLOT_H, display: "flex", alignItems: "flex-start", justifyContent: "flex-end", paddingRight: 12, paddingTop: 6 }}>
                  <span style={{ fontSize: 9, color: "#b0b0c8", fontWeight: 750, textTransform: "uppercase", letterSpacing: "0.02em", lineHeight: 1 }}>
                    {h === 0 ? "12 am" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`}
                  </span>
                </div>
              ))}
            </div>

            {/* Day columns */}
            {week.map((d, di) => {
              const ds      = toStr(d);
              const isToday = ds === today;
              const isWknd  = di >= 5;
              const appts   = appointments.filter((a) => a.date === ds);

              return (
                <div key={ds} style={{
                  position: "relative",
                  borderRight: di < 6 ? "1px solid #f0f0f8" : "none",
                  background: isToday ? "linear-gradient(to bottom, rgba(124, 58, 237, 0.03) 0%, transparent 100%)" : isWknd ? "#fbfbfb" : "transparent",
                }}>
                  {/* Hour grid lines */}
                  {HOURS.map((h) => (
                    <div key={h} style={{ height: SLOT_H, borderBottom: h % 2 === 0 ? "1px solid #f0f0f8" : "1px dashed #f5f3f9" }} />
                  ))}

                  {/* Current time indicator */}
                  {isToday && (
                    <div style={{ position: "absolute", top: nowTop, left: 0, right: 0, zIndex: 5, pointerEvents: "none" }}>
                      <div style={{ position: "relative", height: 2, background: "#ef4444" }}>
                        <div style={{ position: "absolute", left: -4, top: "50%", transform: "translateY(-50%)", width: 8, height: 8, borderRadius: "50%", background: "#ef4444", boxShadow: "0 0 8px rgba(239,68,68,0.5)" }} />
                      </div>
                    </div>
                  )}

                  {/* Appointment blocks */}
                  <div style={{ position: "absolute", inset: 0 }}>
                    {layoutLanes(appts).map(({ appt, lane, lanes }) => (
                      <Block key={appt.id} appt={appt} onClick={() => setSelected(appt)} staffList={staffList} lane={lane} lanes={lanes} showStaff />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      )}

      {/* ── Phones: day chips, then the staff-column grid or the agenda list ── */}
      <div className="mobile-only mobile-only-flex" style={{ flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <h1 className="m-h1">Bookings</h1>
            <label className="m-link" style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 4, marginTop: 6 }}>
              {mobileDayLabel} <ChevronDown size={15} />
              <input type="date" value={mobileDay} onChange={(e) => e.target.value && setMobileDay(e.target.value)} aria-label="Pick a day"
                style={{ position: "absolute", inset: 0, opacity: 0, width: "100%" }} />
            </label>
            {mobileDay !== today && (
              <button type="button" className="m-link" onClick={() => setMobileDay(today)} style={{ marginLeft: 12, color: "#6b7280" }}>Today</button>
            )}
          </div>
          <div className="m-seg" style={{ width: 150, flexShrink: 0 }}>
            {(["day", "list"] as const).map((m) => (
              <button key={m} type="button" className={mobileMode === m ? "is-active" : ""} onClick={() => setMobileMode(m)} style={{ textTransform: "capitalize" }}>{m}</button>
            ))}
          </div>
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {mobileWeek.map((d, i) => {
            const ds = toStr(d);
            const isSel = ds === mobileDay;
            const count = appointments.filter((a) => a.date === ds && a.status !== "cancelled").length;
            return (
              <button key={ds} type="button" onClick={() => setMobileDay(ds)} style={{
                flex: "1 1 0", minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
                padding: "10px 0 8px", borderRadius: 18, cursor: "pointer",
                border: isSel ? "1px solid #7C3AED" : "1px solid #e5e5ec",
                background: isSel ? "#7C3AED" : "#fff",
                boxShadow: isSel ? "0 8px 18px rgba(124,58,237,.3)" : "none",
              }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: isSel ? "rgba(255,255,255,.85)" : "#4b4b5c" }}>{DAYS[i]}</span>
                <span style={{ fontSize: 20, fontWeight: 700, color: isSel ? "#fff" : ds === today ? "#7C3AED" : "#111118" }}>{d.getDate()}</span>
                <span style={{ display: "flex", gap: 3, height: 5 }}>
                  {Array.from({ length: Math.min(count, 3) }, (_, k) => (
                    <span key={k} style={{ width: 5, height: 5, borderRadius: "50%", background: isSel ? "#fff" : "#7C3AED" }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        {mobileMode === "day" ? (
          <MobileDayGrid
            day={mobileDay}
            today={today}
            nowMin={nowMin}
            appts={appointments.filter((a) => a.date === mobileDay)}
            staff={staffList.filter((s) => s.isActive !== false)}
            onSelect={setSelected}
          />
        ) : (
          <>
            <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} aria-label="Filter by staff"
              style={{ padding: "12px 14px", borderRadius: 16, border: "1px solid #e5e5ec", background: "#fff", fontSize: 14, fontWeight: 700, color: "#4b4b5c" }}>
              <option value="all">All Staff</option>
              {staffList.filter((s) => s.isActive !== false).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
        {/* Agenda list */}
        <div className="m-list">
          {mobileDayAppts.length === 0 ? (
            <div style={{ padding: "48px 20px", textAlign: "center", color: "#b0b0c8", fontSize: 14 }}>No appointments on this day.</div>
          ) : (
            mobileDayAppts.map((a, i) => {
              const cfg = STATUS[a.status];
              const staff = staffList.find((s) => s.id === a.staffId);
              const accent = staff?.color ?? cfg.color;
              const isLast = i === mobileDayAppts.length - 1;
              return (
                <div
                  key={a.id}
                  onClick={() => setSelected(a)}
                  style={{ display: "flex", gap: 12, padding: "14px 16px", borderBottom: isLast ? "none" : "1px solid #f8f8fc", cursor: "pointer" }}
                >
                  <div style={{ width: 58, flexShrink: 0, textAlign: "right", paddingTop: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#1a1a2e", whiteSpace: "nowrap" }}>{fmtTime(a.startTime)}</div>
                    <div style={{ fontSize: 11, color: "#9898b0", marginTop: 2, whiteSpace: "nowrap" }}>{fmtTime(a.endTime)}</div>
                  </div>
                  <div style={{ width: 4, borderRadius: 2, background: accent, flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 750, color: "#1a1a2e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.clientName}</span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 9, fontWeight: 800, color: cfg.color, background: cfg.bg, padding: "3px 8px", borderRadius: 20, whiteSpace: "nowrap", flexShrink: 0 }}>
                        <span style={{ width: 4, height: 4, borderRadius: "50%", background: cfg.dot }} />
                        {cfg.label}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: "#9898b0", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.serviceNames.join(", ")}</div>
                    <div style={{ fontSize: 11, color: "#9898b0", marginTop: 4, display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: accent, flexShrink: 0 }} />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.staffName}</span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
          </>
        )}

        <Link href={`/dashboard/appointments?book=1&date=${mobileDay}`} aria-label="New booking" style={{
          position: "fixed", right: 18, bottom: "calc(90px + env(safe-area-inset-bottom, 0px))", zIndex: 44,
          width: 62, height: 62, borderRadius: 22, background: "#7C3AED", color: "#fff", display: "grid", placeItems: "center",
          boxShadow: "0 12px 28px rgba(124,58,237,.4)",
        }}>
          <Plus size={30} />
        </Link>
      </div>

      {/* ── Legend ── */}
      <div className="cal-legend" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
        {Object.entries(STATUS).map(([k, cfg]) => (
          <div key={k} style={{
            display: "flex", alignItems: "center", gap: 6,
            padding: "5px 12px", borderRadius: 20,
            background: cfg.bg, border: `1px solid ${cfg.color}15`,
            boxShadow: "0 2px 6px rgba(0,0,0,0.02)"
          }}>
            <div style={{ width: 6, height: 6, borderRadius: "50%", background: cfg.dot }} />
            <span style={{ fontSize: 10, fontWeight: 800, color: cfg.color, textTransform: "uppercase", letterSpacing: "0.03em" }}>{cfg.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
