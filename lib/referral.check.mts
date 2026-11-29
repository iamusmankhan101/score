// Self-check for applyReferral (lib/loyalty.ts) — run: npx tsx lib/referral.check.mts
import assert from "node:assert/strict";
const mem: Record<string, string> = {};
Object.assign(globalThis, {
  window: globalThis,
  localStorage: { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; }, removeItem: (k: string) => { delete mem[k]; } },
  fetch: async () => ({ ok: true, json: async () => ({}) }),
});
const { applyReferral, awardPoints } = await import("./loyalty.js");
type C = Parameters<typeof applyReferral>[0];

const s = { enabled: true, pointsPerRupee: 0.01, rupeePerPoint: 1, silverMin: 500, goldMin: 2000, platinumMin: 5000, referralCredit: 500 };
const sara = { id: "sara", name: "Sara", phone: "0300", totalVisits: 5, totalSpend: 20000, loyaltyPoints: 100, loyaltyPointsEarned: 100 } as C;
let hina = { id: "hina", name: "Hina", phone: "0301", totalVisits: 1, totalSpend: 3000, referredBy: "sara" } as C;
let all = [sara, hina];

// first paid visit: Hina earns 30 pts for the bill, then both get Rs 500 = 500 pts
hina = awardPoints(hina, 3000, s, "inv1");
let r = applyReferral(hina, all.map((c) => c.id === "hina" ? hina : c), s, "INV-1");
assert.equal(r.client.loyaltyPoints, 530);
assert.ok(r.client.referralRewardedAt);
assert.equal(r.clients.find((c) => c.id === "sara")!.loyaltyPoints, 600);
assert.equal(r.clients.find((c) => c.id === "hina")!.loyaltyPoints, 530);   // list carries the updated newcomer
all = r.clients;

// next visit: nothing more
r = applyReferral(r.client, all, s, "INV-2");
assert.equal(r.clients.find((c) => c.id === "sara")!.loyaltyPoints, 600);

// rupeePerPoint 2 → Rs 500 = 250 pts
const r2 = applyReferral({ ...hina, referralRewardedAt: undefined } as C, [sara, hina], { ...s, rupeePerPoint: 2 }, "x");
assert.equal(r2.clients.find((c) => c.id === "sara")!.loyaltyPoints, 350);

// no credit: loyalty off, credit 0, self-referral, referrer deleted, nobody referred
const fresh = { ...hina, referralRewardedAt: undefined, loyaltyPoints: 0 } as C;
assert.equal(applyReferral(fresh, [sara, fresh], { ...s, enabled: false }, "x").client.loyaltyPoints, 0);
assert.equal(applyReferral(fresh, [sara, fresh], { ...s, referralCredit: 0 }, "x").client.loyaltyPoints, 0);
assert.equal(applyReferral({ ...fresh, referredBy: "hina" } as C, [fresh], s, "x").client.loyaltyPoints, 0);
assert.equal(applyReferral(fresh, [fresh], s, "x").client.loyaltyPoints, 0);
assert.equal(applyReferral({ ...fresh, referredBy: undefined } as C, [sara, fresh], s, "x").client.loyaltyPoints, 0);
console.log("referral checks passed");
