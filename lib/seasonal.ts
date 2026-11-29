/**
 * Seasonal offers ("Eid party makeup — 20% off"): the owner sets a message and
 * a start/end date, and the daily /api/cron/winback scan sends it to every
 * reachable client (or only those who've had a service in one category), a
 * capped batch per day until everyone has had it once or the offer ends.
 * Queueing is in lib/winback-queue.ts (enqueueSeasonalForUser).
 */

export interface SeasonalOffer {
  id: string;
  name: string;
  message: string;
  /** YYYY-MM-DD, inclusive. */
  start: string;
  end: string;
  /** Service category (e.g. "bridal"); empty = all clients. */
  category?: string;
  enabled: boolean;
}

interface Client { id: string; name: string; phone?: string; whatsappOptedOut?: boolean }
interface Service { id: string; category?: string }
interface Appt { clientId: string; status: string; serviceIds?: string[] }
interface Invoice { clientId?: string; items?: { type?: string; sourceId?: string }[] }

export const activeOffers = (offers: SeasonalOffer[] | undefined, today: string) =>
  (offers ?? []).filter((o) => o.enabled && o.message.trim() && o.start <= today && today <= o.end);

/** Clients this offer goes to (before de-duplication against what's already been queued). */
export function seasonalAudience(offer: SeasonalOffer, clients: Client[], services: Service[], appts: Appt[], invoices: Invoice[]): Client[] {
  const reachable = clients.filter((c) => c.phone && !c.whatsappOptedOut);
  if (!offer.category) return reachable;
  const inCat = new Set(services.filter((s) => s.category === offer.category).map((s) => s.id));
  const had = new Set<string>();
  for (const a of appts) if (a.status === "completed" && a.serviceIds?.some((id) => inCat.has(id))) had.add(a.clientId);
  for (const inv of invoices) if (inv.clientId && inv.items?.some((i) => i.type === "service" && i.sourceId && inCat.has(i.sourceId))) had.add(inv.clientId);
  return reachable.filter((c) => had.has(c.id));
}
