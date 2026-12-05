import type { Stats } from "../types";

// Feedback counts only mean something where feedback can be given; the
// read-only public view shows the 3★ count instead.
export function StatsBar({ stats, showFeedback }: { stats: Stats | null; showFeedback: boolean }) {
  if (!stats) return null;
  const items = [
    { label: "Jobs scanned", value: stats.total },
    { label: "5★ matches", value: stats.byScore["5"] ?? 0 },
    { label: "4★ matches", value: stats.byScore["4"] ?? 0 },
    ...(showFeedback
      ? [
          { label: "Marked relevant", value: stats.relevant },
          { label: "Not relevant", value: stats.notRelevant },
        ]
      : [{ label: "3★ matches", value: stats.byScore["3"] ?? 0 }]),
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
