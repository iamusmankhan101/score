import type { CSSProperties } from "react";

/** A grey shimmering block standing in for content that is still loading. */
export function Skeleton({ width = "100%", height = 14, radius = 8, style }: { width?: number | string; height?: number | string; radius?: number; style?: CSSProperties }) {
  return <div className="skeleton" aria-hidden="true" style={{ width, height, borderRadius: radius, ...style }} />;
}

const card: CSSProperties = { background: "#fff", border: "1px solid #ece9f5", borderRadius: 18, padding: 18 };

/**
 * Placeholder for a dashboard-style page (stat cards, then panels) while its data
 * syncs, so an empty salon isn't shown as "PKR 0 / no clients" in the meantime.
 */
export default function PageSkeleton({ stats = 4, panels = 3 }: { stats?: number; panels?: number }) {
  return (
    <div role="status" aria-label="Loading" style={{ padding: "24px 20px", display: "grid", gap: 16 }}>
      <Skeleton width={220} height={30} radius={10} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12 }}>
        {Array.from({ length: stats }, (_, i) => (
          <div key={i} style={card}>
            <Skeleton width="55%" height={11} />
            <Skeleton width="70%" height={24} style={{ marginTop: 12 }} />
            <Skeleton width="40%" height={10} style={{ marginTop: 10 }} />
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 12 }}>
        {Array.from({ length: panels }, (_, i) => (
          <div key={i} style={card}>
            <Skeleton width="45%" height={14} />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16 }}>
                <Skeleton width={36} height={36} radius={18} />
                <div style={{ flex: 1 }}>
                  <Skeleton width="65%" height={12} />
                  <Skeleton width="35%" height={10} style={{ marginTop: 7 }} />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div style={card}>
        <Skeleton width="30%" height={14} />
        <Skeleton height={180} radius={12} style={{ marginTop: 16 }} />
      </div>
    </div>
  );
}
