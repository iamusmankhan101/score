"use client";

/** "Referred by" picker: any saved client but this one, by name with phone. */

import { useMemo } from "react";
import { getStoredClients } from "@/lib/storage";

export default function ReferrerSelect({ value, onChange, selfId, disabled, style }: {
  value: string; onChange: (id: string) => void; selfId?: string; disabled?: boolean; style?: React.CSSProperties;
}) {
  const clients = useMemo(() => getStoredClients().filter((c) => c.id !== selfId).sort((a, b) => a.name.localeCompare(b.name)), [selfId]);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} style={style}>
      <option value="">— nobody —</option>
      {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
    </select>
  );
}
