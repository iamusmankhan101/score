/**
 * Multi-day bookings (one appointment per day, sharing bookingGroupId) get ONE
 * of each client message for the whole booking: the confirmation and the
 * reminder go with the first day and list every day; the thank-you goes after
 * the last day. Pure, so the browser scheduler and the server crons agree.
 */

interface Day {
  id: string; date: string; startTime: string; status: string;
  bookingGroupId?: string; serviceNames?: string[];
}

const FREED = new Set(["cancelled", "no-show"]);

/** Every still-active day of this appointment's booking, in order ([appt] for a single-day one). */
export function bookingDays<A extends Day>(appt: A, all: A[]): A[] {
  if (!appt.bookingGroupId) return [appt];
  const days = all.filter((a) => a.bookingGroupId === appt.bookingGroupId && !FREED.has(a.status));
  return (days.length ? days : [appt]).sort((x, y) => (x.date + x.startTime).localeCompare(y.date + y.startTime));
}

/** Not the first day of a multi-day booking — its confirmation/reminder rides with day 1. */
export const notFirstDay = <A extends Day>(appt: A, all: A[]) => bookingDays(appt, all)[0].id !== appt.id;
/** Not the last day of a multi-day booking — the thank-you waits for the last one. */
export const notLastDay = <A extends Day>(appt: A, all: A[]) => bookingDays(appt, all).at(-1)!.id !== appt.id;

const to12h = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m ?? 0).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};
const dayLabel = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export interface ScheduleDay { date: string; startTime: string; serviceNames?: string[] }

/** "Your booking days:\n• Sun 30 Nov, 2:00 PM — Hair styling\n…" appended to a message; unchanged for one day. */
export function withSchedule(text: string, days: ScheduleDay[]): string {
  if (days.length < 2) return text;
  const lines = days.map((d) => `• ${dayLabel(d.date)}, ${to12h(d.startTime)}${d.serviceNames?.length ? ` — ${d.serviceNames.join(", ")}` : ""}`);
  return `${text}\n\nYour booking days:\n${lines.join("\n")}`;
}
