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
   * Stamp card, running alongside points with its own balance
   * (Client.loyaltyStamps): one stamp per `stampEvery` rupees of each bill,
   * and a full card of `stampsPerCard` buys one free `stampServiceId`.
   */
  stampCard?: boolean;
  stampEvery?: number;
  stampsPerCard?: number;
  stampServiceId?: string;
  /** Points a brand-new client gets on their first paid visit (0 = off). */
  welcomeBonus?: number;
  /** Stamps a brand-new client gets on their first paid visit (0 = off). */
  welcomeStamps?: number;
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

export const stampsOn = (s: Partial<LoyaltySettings> | undefined) => !!(s?.enabled && s.stampCard);
export const stampCardSize = (s: Partial<LoyaltySettings> | undefined) => Math.max(1, Math.floor(Number(s?.stampsPerCard) || 10));
const stampEvery = (s: Partial<LoyaltySettings>) => Math.max(0, Number(s.stampEvery) || 500);

/** The stamp card's free service as a POS reward (costs a full card of stamps), or null. */
export function stampReward(s: LoyaltySettings): (LoyaltyReward & { stamps: true }) | null {
  if (!stampsOn(s) || !s.stampServiceId) return null;
  return { id: "stamp-card", serviceId: s.stampServiceId, points: stampCardSize(s), stamps: true };
}

function addStamps(client: Client, n: number, type: LoyaltyTransaction["type"], note: string, appointmentId?: string): Client {
  const updated = {
    ...client,
    loyaltyStamps: Math.max(0, (client.loyaltyStamps ?? 0) + n),
    loyaltyStampsEarned: (client.loyaltyStampsEarned ?? 0) + Math.max(0, n),
  };
  appendHistory({ clientId: client.id, type, points: n, note, appointmentId, unit: "stamp" }, updated);
  return updated;
}

/** Gives the points (and stamps, when the stamp card is on) a paid visit earns, plus the one-time welcome gift. */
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
  const isNew = !client.welcomeBonusAt && !(client.loyaltyPointsEarned ?? 0) && !(client.loyaltyStampsEarned ?? 0) && (client.totalVisits ?? 0) <= 1;
  if (isNew) {
    const bonusPts = Math.max(0, Math.floor(Number(settings.welcomeBonus) || 0));
    const bonusStamps = stampsOn(settings) ? Math.max(0, Math.floor(Number(settings.welcomeStamps) || 0)) : 0;
    if (bonusPts > 0) {
      updated = { ...updated, loyaltyPoints: (updated.loyaltyPoints ?? 0) + bonusPts, loyaltyPointsEarned: bonusPts };
      appendHistory({ clientId: client.id, type: "adjust", points: bonusPts, note: "Welcome gift", appointmentId }, updated);
    }
    if (bonusStamps > 0) updated = addStamps(updated, bonusStamps, "adjust", "Welcome gift", appointmentId);
    if (bonusPts > 0 || bonusStamps > 0) updated = { ...updated, welcomeBonusAt: new Date().toISOString() };
  }
  const pts = calcPointsToEarn(amount, settings.pointsPerRupee);
  if (pts > 0) {
    updated = {
      ...updated,
      loyaltyPoints:       (updated.loyaltyPoints       ?? 0) + pts,
      loyaltyPointsEarned: (updated.loyaltyPointsEarned ?? 0) + pts,
    };
    appendHistory({ clientId: client.id, type: "earn", points: pts, note: `Earned for Rs. ${amount} appointment`, appointmentId }, updated);
  }
  const every = stampEvery(settings);
  const stamps = stampsOn(settings) && every > 0 ? Math.floor(amount / every) : 0;
  if (stamps > 0) updated = addStamps(updated, stamps, "earn", `Stamp${stamps > 1 ? "s" : ""} for Rs. ${amount} bill`, appointmentId);
  return updated;
}

/** Takes stamps off the card (a full card spent on the free service, or a manual correction). */
export function redeemStamps(client: Client, n: number, note: string, appointmentId?: string): Client {
  const actual = Math.min(n, client.loyaltyStamps ?? 0);
  if (actual <= 0) return client;
  return addStamps(client, -actual, "redeem", note, appointmentId);
}

/** Manually add stamps. */
export function adjustStamps(client: Client, n: number, note: string): Client {
  return n > 0 ? addStamps(client, n, "adjust", note) : client;
}

/** Stamp-card receipt line, e.g. "You now have 7/10 stamps — just 3 more for your free Facial!". Empty when the stamp card is off. */
export function stampProgressLine(stamps: number, settings: Partial<LoyaltySettings> | undefined, rewardName = "reward"): string {
  if (!stampsOn(settings)) return "";
  const size = stampCardSize(settings);
  const have = Math.max(0, Math.floor(stamps));
  if (have >= size) return `🎁 Your stamp card is full (${have}/${size}) — your free ${rewardName} is ready on your next visit!`;
  return `⭐ You now have ${have}/${size} stamps — just ${size - have} more for your free ${rewardName}!`;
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
  const entries = getClientHistory(client.id).filter((t) => t.appointmentId === invoiceId);
  const sum = (stamp: boolean) => entries
    .filter((t) => (t.unit === "stamp") === stamp)
    .reduce((s, t) => s + (t.type === "earn" ? t.points : t.type === "adjust" && t.points < 0 ? t.points : 0), 0);
  let updated = client;
  const pts = sum(false);
  if (pts > 0) {
    updated = {
      ...updated,
      loyaltyPoints: Math.max(0, (updated.loyaltyPoints ?? 0) - pts),
      loyaltyPointsEarned: Math.max(0, (updated.loyaltyPointsEarned ?? 0) - pts),
    };
    appendHistory({ clientId: client.id, type: "adjust", points: -pts, note, appointmentId: invoiceId }, updated);
  }
  const stamps = sum(true);
  if (stamps > 0) {
    updated = { ...updated, loyaltyStamps: Math.max(0, (updated.loyaltyStamps ?? 0) - stamps), loyaltyStampsEarned: Math.max(0, (updated.loyaltyStampsEarned ?? 0) - stamps) };
    appendHistory({ clientId: client.id, type: "adjust", points: -stamps, note, appointmentId: invoiceId, unit: "stamp" }, updated);
  }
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

/**
 * Referral credit: on the referred client's next paid visit (normally their
 * first), they and whoever referred them (Client.referredBy) each get
 * `referralCredit` rupees as points — once, stamped with referralRewardedAt.
 * Returns both updated; `clients` is the full list holding the referrer.
 */
export function applyReferral(client: Client, clients: Client[], settings: LoyaltySettings, ref: string): { client: Client; clients: Client[] } {
  const pts = Math.ceil((Number(settings.referralCredit) || 0) / (Number(settings.rupeePerPoint) || 1));
  const referrerId = client.referredBy;
  if (!settings.enabled || pts <= 0 || !referrerId || referrerId === client.id || client.referralRewardedAt
    || !clients.some((c) => c.id === referrerId)) return { client, clients };
  const updated = { ...adjustPoints(client, pts, `Referral welcome credit · ${ref}`), referralRewardedAt: new Date().toISOString() };
  return {
    client: updated,
    clients: clients.map((c) => c.id === referrerId ? adjustPoints(c, pts, `Referred ${client.name} · ${ref}`) : c.id === client.id ? updated : c),
  };
}
