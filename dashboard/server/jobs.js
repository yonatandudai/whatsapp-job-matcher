// Shared job logic: filter validation, in-memory matching/sorting, and stats.
// Both stores (memory and MongoDB) use these so they behave the same way.

export const FEEDBACK_FILTERS = ["any", "unrated", "relevant", "not_relevant"];
export const FEEDBACK_VALUES = ["relevant", "not_relevant", null];

export class ValidationError extends Error {}

// Turns raw query-string values into validated filters.
export function parseFilters(query = {}) {
  const filters = { minScore: 1, group: "", q: "", feedback: "any" };

  if (query.minScore !== undefined) {
    const n = Number(query.minScore);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      throw new ValidationError("minScore must be an integer from 1 to 5");
    }
    filters.minScore = n;
  }
  if (query.group !== undefined) filters.group = String(query.group);
  if (query.q !== undefined) filters.q = String(query.q).trim();
  if (query.feedback !== undefined) {
    if (!FEEDBACK_FILTERS.includes(query.feedback)) {
      throw new ValidationError(`feedback must be one of: ${FEEDBACK_FILTERS.join(", ")}`);
    }
    filters.feedback = query.feedback;
  }
  return filters;
}

export function matchesFilters(job, { minScore, group, q, feedback }) {
  if (job.fitScore < minScore) return false;
  if (group && job.group !== group) return false;
  if (feedback === "unrated" && job.feedback) return false;
  if ((feedback === "relevant" || feedback === "not_relevant") && job.feedback !== feedback) return false;
  if (q) {
    const needle = q.toLowerCase();
    const haystack = [job.title, job.company, job.reason, job.text, ...(job.locations ?? []).map((l) => l.name)].filter(Boolean).join("\n").toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  return true;
}

// Best fit first, newest first within the same score.
export function compareJobs(a, b) {
  return b.fitScore - a.fitScore || String(b.postedAt).localeCompare(String(a.postedAt));
}

export function computeStats(jobs) {
  const byScore = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let relevant = 0;
  let notRelevant = 0;
  for (const job of jobs) {
    if (byScore[job.fitScore] !== undefined) byScore[job.fitScore]++;
    if (job.feedback === "relevant") relevant++;
    else if (job.feedback === "not_relevant") notRelevant++;
  }
  return { total: jobs.length, byScore, relevant, notRelevant, unrated: jobs.length - relevant - notRelevant };
}
