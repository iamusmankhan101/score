import { settingsStore } from "./settings-store";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const timeToMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + (m || 0); };
export const minToTime = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** The salon's opening hours (Account → Business hours) for a YYYY-MM-DD date, in minutes since midnight. */
export function salonHoursFor(date: string): { open: boolean; from: number; to: number } {
  const [y, m, d] = date.split("-").map(Number);
  const name = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  const entry = (settingsStore as { hours?: { day: string; open: boolean; from: string; to: string }[] }).hours?.find((h) => h.day === name);
  if (!entry) return { open: true, from: 9 * 60, to: 20 * 60 };
  return { open: entry.open, from: timeToMin(entry.from), to: timeToMin(entry.to) };
}
