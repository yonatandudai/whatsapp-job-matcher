import { useCallback, useEffect, useState } from "react";
import { fetchGroups, fetchHealth, fetchJobs, fetchStats, sendFeedback } from "./api";
import type { Feedback, Filters, Job, Stats } from "./types";
import { FiltersBar } from "./components/FiltersBar";
import { JobCard } from "./components/JobCard";
import { StatsBar } from "./components/StatsBar";

const REPO_URL = "https://github.com/yonatandudai/whatsapp-job-matcher";
const DEFAULT_FILTERS: Filters = { minScore: 3, group: "", q: "", feedback: "any" };

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export default function App() {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const debouncedQ = useDebounced(filters.q, 250);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [readOnly, setReadOnly] = useState(false);

  useEffect(() => {
    fetchHealth()
      .then((h) => {
        setIsDemo(h.store === "memory");
        setReadOnly(h.readOnly);
      })
      .catch(() => setIsDemo(false));
  }, []);

  const refreshStats = useCallback(() => {
    fetchStats().then(setStats).catch(() => setStats(null));
  }, []);

  useEffect(() => {
    fetchGroups().then(setGroups).catch(() => setGroups([]));
    refreshStats();
  }, [refreshStats]);

  const { minScore, group, feedback } = filters;
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchJobs({ minScore, group, feedback, q: debouncedQ })
      .then((result) => {
        if (cancelled) return;
        setJobs(result);
        setError(null);
      })
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [minScore, group, feedback, debouncedQ]);

  async function handleFeedback(job: Job, value: Feedback) {
    const next = job.feedback === value ? null : value; // clicking the active button clears it
    const setFor = (fb: Feedback) => setJobs((all) => all.map((j) => (j.id === job.id ? { ...j, feedback: fb } : j)));
    setFor(next); // optimistic update
    try {
      await sendFeedback(job.id, next);
      refreshStats();
    } catch (err) {
      setFor(job.feedback);
      setError(`Couldn't save feedback: ${(err as Error).message}`);
    }
  }

  return (
    <div className="page">
      <header className="header">
        <div>
          <h1>Job Matcher</h1>
          <p className="subtitle">Job postings from WhatsApp groups, scored 1–5 for fit by a local LLM.</p>
        </div>
        <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer">
          View on GitHub ↗
        </a>
      </header>

      {isDemo ? (
        <p className="demo-note">
          Demo with sample data. The real pipeline reads WhatsApp on my laptop every night — feedback you give here is
          kept until the demo server restarts.
        </p>
      ) : (
        readOnly && (
          <p className="demo-note">
            Real postings from my nightly WhatsApp scan, updated daily. To protect the people who posted them, message
            text, links, contact details and group names are hidden.
          </p>
        )
      )}

      <StatsBar stats={stats} />
      <FiltersBar
        filters={filters}
        groups={groups}
        showFeedback={!readOnly}
        onChange={setFilters}
        onReset={() => setFilters(DEFAULT_FILTERS)}
      />

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      <div className="results-meta" aria-live="polite">
        {loading ? "Loading…" : `${jobs.length} job${jobs.length === 1 ? "" : "s"}`}
      </div>

      <main className="job-list">
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} onFeedback={readOnly ? undefined : handleFeedback} />
        ))}
        {!loading && jobs.length === 0 && !error && (
          <div className="empty">No jobs match these filters. Try a lower minimum score or clear the search.</div>
        )}
      </main>
    </div>
  );
}
