import { db } from "@/lib/db";
import { backupExistingSalonData } from "@/lib/data-backup";

export type LeadSettings = {
  leadIntegrations?: {
    websiteKey?: string;
    facebook?: { pageId?: string; pageName?: string; appId?: string; appSecret?: string; pageToken?: string; verifyToken?: string; callbackUrl?: string; connectedAt?: string };
  };
};

export async function readSalonSettings(userId: string): Promise<LeadSettings> {
  const row = await db.execute({ sql: "SELECT data FROM salon_data WHERE entity = ?", args: [`${userId}_settings`] });
  if (!row.rows.length) return {};
  try { return JSON.parse(row.rows[0].data as string) as LeadSettings; } catch { return {}; }
}

export async function saveSalonSettings(userId: string, settings: LeadSettings): Promise<void> {
  const key = `${userId}_settings`;
  await backupExistingSalonData(key, userId);
  await db.execute({ sql: "INSERT OR REPLACE INTO salon_data (entity, data, updated_at) VALUES (?, ?, ?)", args: [key, JSON.stringify(settings), new Date().toISOString()] });
}
