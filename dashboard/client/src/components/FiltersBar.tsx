import type { FeedbackFilter, Filters } from "../types";

interface Props {
  filters: Filters;
  groups: string[];
  showFeedback: boolean;
  onChange: (filters: Filters) => void;
  onReset: () => void;
}

const FEEDBACK_OPTIONS: { value: FeedbackFilter; label: string }[] = [
  { value: "any", label: "Any feedback" },
  { value: "unrated", label: "Not rated yet" },
  { value: "relevant", label: "Relevant" },
  { value: "not_relevant", label: "Not relevant" },
];

export function FiltersBar({ filters, groups, showFeedback, onChange, onReset }: Props) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...filters, [key]: value });

  return (
    <section className="filters" aria-label="Filters">
      <div className="score-filter" role="group" aria-label="Minimum fit score">
        <span className="filter-label">Min score</span>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={`chip ${filters.minScore === n ? "chip-active" : ""}`}
            aria-pressed={filters.minScore === n}
            onClick={() => set("minScore", n)}
          >
            {n}★
          </button>
        ))}
      </div>

      <input
        className="search"
        type="search"
        placeholder={showFeedback ? "Search title, company, text…" : "Search title or reason…"}
        aria-label="Search"
        dir="auto"
        value={filters.q}
        onChange={(e) => set("q", e.target.value)}
      />

      <select aria-label="Group" value={filters.group} onChange={(e) => set("group", e.target.value)}>
        <option value="">All groups</option>
        {groups.map((g) => (
          <option key={g} value={g}>
            {g}
          </option>
        ))}
      </select>

      {showFeedback && (
        <select
          aria-label="Feedback"
          value={filters.feedback}
          onChange={(e) => set("feedback", e.target.value as FeedbackFilter)}
        >
          {FEEDBACK_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}

      <button type="button" className="link-button" onClick={onReset}>
        Reset
      </button>
    </section>
  );
}
