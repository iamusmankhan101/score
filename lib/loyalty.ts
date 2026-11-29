import { saveLoyaltyHistoryToDB, syncWalletPass } from "./turso-sync";
import type { Client, LoyaltyTransaction } from "./types";
import { locationUserKey } from "./locations";

const HISTORY_KEY = "werzio_loyalty_history";

export type LoyaltyTier = "none" | "bronze" | "silver" | "gold" | "platinum";

export interface LoyaltySettings {
  enabled: boolean;
  pointsPerRupee: number;
  rupeePerPoint: number;
  silverMin: number;
  goldMin: number;
  platinumMin: number;
  /** Services a client can take free for a set number of points, besides the cash discount. */
  rewards?: LoyaltyReward[];
  /**
   * Referral credit in PKR (0 = off): when a client someone referred
   * (Client.referredBy) pays for their first visit, both get this much as
   * points at the redemption rate.
   */
  referralCredit?: number;
  /**
   * Stamp-card mode: the same points under the hood (1 stamp = 1 point, earned
   * at pointsPerRupee = 1 / Rs-per-stamp), shown to clients as a card of
   * `stampsPerCard` circles, with a progress line on the WhatsApp receipt.
   */
  stampCard?: boolean;
  stampsPerCard?: number;
  /** The other mode's earning rate, kept so switching points ⇄ stamps restores it. */
  savedPointsRate?: number;
  savedStampRate?: number;
  /** Points/stamps a brand-new client gets on their first paid visit (0 = off). */
  welcomeBonus?: number;
}

export interface LoyaltyReward {
  id: string;
  serviceId: string;
  /** Points it costs. */
  points: number;
}

export const TIER_META: Record<LoyaltyTier, { label: string; color: string; bg: string; emoji: string }> = {
  platinum: { label: "Platinum", color: "#6b21a8", bg: "#f3e8ff", emoji: "💎" },
  gold:     { label: "Gold",     color: "#92400e", bg: "#fef3c7", emoji: "🥇" },
  silver:   { label: "Silver",   color: "#374151", bg: "#f1f5f9", emoji: "🥈" },
  bronze:   { label: "Bronze",   color: "#78350f", bg: "#fef9c3", emoji: "🥉" },
  none:     { label: "Member",   color: "#7c3aed", bg: "#ede9fe", emoji: "⭐" },
};

export function getTier(lifetimeEarned: number, s: LoyaltySettings): LoyaltyTier {
  if (lifetimeEarned >= s.platinumMin) return "platinum";
  if (lifetimeEarned >= s.goldMin)     return "gold";
  if (lifetimeEarned >= s.silverMin)   return "silver";
  if (lifetimeEarned > 0)              return "bronze";
  return "none";
}

export function nextTierThreshold(lifetimeEarned: number, s: LoyaltySettings): { tier: LoyaltyTier; needed: number } | null {
  if (lifetimeEarned < s.silverMin)   return { tier: "silver",   needed: s.silverMin   - lifetimeEarned };
  if (lifetimeEarned < s.goldMin)     return { tier: "gold",     needed: s.goldMin     - lifetimeEarned };
  if (lifetimeEarned < s.platinumMin) return { tier: "platinum", needed: s.platinumMin - lifetimeEarned };
  return null;
}

export function calcPointsToEarn(amount: number, ppr: number): number {
  return Math.floor(amount * ppr);
}

export function pointsToRupees(points: number, rpp: number): number {
  return points * rpp;
}

// ── Transaction History ────────────────────────────────────────────────────────

export function getLoyaltyHistory(): LoyaltyTransaction[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(locationUserKey(HISTORY_KEY)) || "[]");
  } catch { return []; }
}

export function getClientHistory(clientId: string): LoyaltyTransaction[] {
  return getLoyaltyHistory().filter((t) => t.clientId === clientId);
}

function appendHistory(tx: Omit<LoyaltyTransaction, "id" | "date">, updatedClient?: unknown) {
  const history = getLoyaltyHistory();
  const entry: LoyaltyTransaction = {
    ...tx,
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    date: new Date().toISOString(),
  };
  history.unshift(entry);
  if (history.length > 2000) history.length = 2000;
  localStorage.setItem(locationUserKey(HISTORY_KEY), JSON.stringify(history));
  saveLoyaltyHistoryToDB(history);
  // Pass the fresh client so the PATCH handler uses current data directly
  // instead of re-fetching from Turso (which may not have settled yet).
  syncWalletPass(tx.clientId, updatedClient);
  return entry;
}

// ── Mutations (return updated client) ──────────────────────────────────────────

export function awardPoints(
  client: Client,
  amount: number,
  settings: LoyaltySettings,
  appointmentId?: string,
): Client {
  if (!settings.enabled) return client;
  let updated = client;
  // Welcome gift: once, and only for a genuinely new client (this is their
  // first visit and they have never earned anything), so turning it on never
  // hands a bonus to every existing regular.
  const bonus = Math.max(0, Math.floor(Number(settings.welcomeBonus) || 0));
  if (bonus > 0 && !client.welcomeBonusAt && !(client.loyaltyPointsEarned ?? 0) && (client.totalVisits ?? 0) <= 1) {
    updated = {
      ...client,
      loyaltyPoints: (client.loyaltyPoints ?? 0) + bonus,
      loyaltyPointsEarned: bonus,
      welcomeBonusAt: new Date().toISOString(),
    };
    appendHistory({ clientId: client.id, type: "adjust", points: bonus, note: "Welcome gift", appointmentId }, updated);
  }
  const pts = calcPointsToEarn(amount, settings.pointsPerRupee);
  if (pts <= 0) return updated;
  updated = {
    ...updated,
    loyaltyPoints:       (updated.loyaltyPoints       ?? 0) + pts,
    loyaltyPointsEarned: (updated.loyaltyPointsEarned ?? 0) + pts,
  };
  appendHistory({ clientId: client.id, type: "earn", points: pts, note: `Earned for Rs. ${amount} appointment`, appointmentId }, updated);
  return updated;
}

/** Stamp-card receipt line, e.g. "You now have 7/10 stamps — just 3 more for your free reward!". Empty when stamp mode is off. */
export function stampProgressLine(balance: number, settings: Partial<LoyaltySettings> | undefined): string {
  if (!settings?.enabled || !settings.stampCard) return "";
  const size = Math.max(1, Math.floor(Number(settings.stampsPerCard) || 10));
  const have = Math.max(0, Math.floor(balance));
  if (have >= size) return `🎁 Your stamp card is full (${have}/${size}) — your free reward is ready on your next visit!`;
  const left = size - have;
  return `⭐ You now have ${have}/${size} stamps — just ${left} more for your free reward!`;
}

/** Recompute a single client's earned points from their completed appointments.
 *  Preserves any manual redemptions. Returns the client unchanged if already correct. */
export function recomputeClientPoints(
  client: Client,
  completedSpend: number,
  settings: LoyaltySettings,
): Client {
  const correctEarned = Math.floor(completedSpend * settings.pointsPerRupee);
  if (client.loyaltyPointsEarned === correctEarned) return client;
  const redeemed  = Math.max(0, (client.loyaltyPointsEarned ?? 0) - (client.loyaltyPoints ?? 0));
  const newBalance = Math.max(0, correctEarned - redeemed);
  return { ...client, loyaltyPointsEarned: correctEarned, loyaltyPoints: newBalance };
}

export function redeemPoints(
  client: Client,
  points: number,
  note: string,
): Client {
  const balance = client.loyaltyPoints ?? 0;
  const actual  = Math.min(points, balance);
  if (actual <= 0) return client;
  const updated = { ...client, loyaltyPoints: balance - actual };
  appendHistory({ clientId: client.id, type: "redeem", points: -actual, note }, updated);
  return updated;
}

/** Takes back the points a POS sale earned (history entries stamped with its invoice id) when that invoice is deleted. */
export function reverseInvoicePoints(client: Client, invoiceId: string, note: string): Client {
  const pts = getClientHistory(client.id)
    .filter((t) => t.appointmentId === invoiceId)
    .reduce((s, t) => s + (t.type === "earn" ? t.points : t.type === "adjust" && t.points < 0 ? t.points : 0), 0);
  if (pts <= 0) return client;
  const updated = {
    ...client,
    loyaltyPoints: Math.max(0, (client.loyaltyPoints ?? 0) - pts),
    loyaltyPointsEarned: Math.max(0, (client.loyaltyPointsEarned ?? 0) - pts),
  };
  appendHistory({ clientId: client.id, type: "adjust", points: -pts, note, appointmentId: invoiceId }, updated);
  return updated;
}

export function adjustPoints(
  client: Client,
  points: number,
  note: string,
): Client {
  const newBal    = Math.max(0, (client.loyaltyPoints ?? 0) + points);
  const newEarned = points > 0
    ? (client.loyaltyPointsEarned ?? 0) + points
    : (client.loyaltyPointsEarned ?? 0);
  const updated = { ...client, loyaltyPoints: newBal, loyaltyPointsEarned: newEarned };
  appendHistory({ clientId: client.id, type: "adjust", points, note }, updated);
  return updated;
}
