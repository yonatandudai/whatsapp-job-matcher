import type { Stats } from "../types";

export function StatsBar({ stats }: { stats: Stats | null }) {
  if (!stats) return null;
  const items = [
    { label: "Jobs scanned", value: stats.total },
    { label: "5★ matches", value: stats.byScore["5"] ?? 0 },
    { label: "4★ matches", value: stats.byScore["4"] ?? 0 },
    { label: "Marked relevant", value: stats.relevant },
    { label: "Not relevant", value: stats.notRelevant },
  ];
  return (
    <section className="stats" aria-label="Summary">
      {items.map((item) => (
        <div className="stat" key={item.label}>
          <div className="stat-value">{item.value}</div>
          <div className="stat-label">{item.label}</div>
        </div>
      ))}
    </section>
  );
}
