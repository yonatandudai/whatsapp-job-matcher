// Shows a job that was posted several times as one card.
//
// The groups repost the same job, and post one copy per city when a job is
// open in several places. Copies are merged when jobs are read; the stored
// postings are never changed. Two postings are the same job if they share a
// title line (which includes the company, when the post names it) and either:
//   - the same link, or
//   - the same requirement bullets, in posts with a "_City_ | _Field_" line.
// Posts with neither a company nor requirements need the same link: two
// "Backend Developer, Tel Aviv" posts may well be different companies.
import { compareJobs, computeStats, matchesFilters } from "./jobs.js";
import { cleanPostText, stripTracking } from "./post-text.js";

const DIRECTION_MARKS = /[\u200e\u200f]/g; // invisible, and not always present
const LOCATION_LINE = /^\s*_([^_\n]+)_\s*\|\s*_[^_\n]+_\s*$/m;
// The board's own pages ("join the group", CV workshop), used by posts that
// don't link to the job. They say nothing about which job it is.
const GENERIC_LINK = /^https?:\/\/(www\.)?referally\.link\//i;
const NO_FILTERS = { minScore: 1, group: "", q: "", feedback: "any" };

const squash = (s) => s.replace(/\s+/g, " ").trim();

function describe(job) {
  const text = cleanPostText(job.text || "").replace(DIRECTION_MARKS, "");
  const firstLine = text.split("\n").find((l) => l.trim()) || job.title || "";
  const title = squash(firstLine).toLowerCase();
  const location = squash(text.match(LOCATION_LINE)?.[1] ?? "");
  const bullets = text.split("\n").filter((l) => /^\s*[-•]\s/.test(l)).map(squash);

  const keys = [];
  if (job.link && !GENERIC_LINK.test(job.link)) keys.push(JSON.stringify(["link", title, stripTracking(job.link)]));
  else keys.push(JSON.stringify(["text", job.title, squash(text)]));
  if (location && bullets.length >= 2) keys.push(JSON.stringify(["requirements", title, bullets]));
  return { job, keys, location };
}

// Returns arrays of { job, keys, location }, one array per job, newest copy first.
export function groupCopies(jobs) {
  const newestFirst = [...jobs].sort((a, b) => String(b.postedAt).localeCompare(String(a.postedAt)));
  const clusterByKey = new Map();
  const clusters = new Set();

  for (const copy of newestFirst.map(describe)) {
    const { keys } = copy;
    // A copy can link two clusters (one by link, one by requirements).
    const matches = [...new Set(keys.map((k) => clusterByKey.get(k)).filter(Boolean))];
    const target = matches[0] ?? { copies: [], keys: [] };
    clusters.add(target);
    for (const other of matches.slice(1)) {
      target.copies.push(...other.copies);
      target.keys.push(...other.keys);
      clusters.delete(other);
    }
    target.copies.push(copy);
    target.keys.push(...keys);
    for (const k of target.keys) clusterByKey.set(k, target);
  }

  return [...clusters].map((c) =>
    c.copies.sort((a, b) => String(b.job.postedAt).localeCompare(String(a.job.postedAt)))
  );
}

export function mergeCopies(copies) {
  const newest = copies[0].job;
  // The LLM sometimes scores copies differently. Use the best score, so a good
  // match isn't hidden, with the reason that belongs to it.
  const best = copies.reduce((a, { job }) => (job.fitScore > a.fitScore ? job : a), newest);
  const merged = {
    ...newest,
    fitScore: best.fitScore,
    reason: best.reason,
    // A repost of a job you already rated keeps that rating.
    feedback: copies.find(({ job }) => job.feedback)?.job.feedback ?? null,
  };

  const byCity = new Map(); // newest link for each city
  for (const { job, location } of copies) {
    if (location && job.link && !byCity.has(location)) byCity.set(location, job.link);
  }
  if (byCity.size > 1) merged.locations = [...byCity].map(([name, link]) => ({ name, link }));
  return merged;
}

export function mergeJobs(jobs) {
  return groupCopies(jobs).map(mergeCopies);
}

// Wraps a job store so that every read sees merged jobs, and feedback on a
// job is saved on all of its copies.
export function createMergedStore(store) {
  return {
    name: store.name,

    async list(filters) {
      // Merge before filtering: score, feedback and text depend on all copies.
      const jobs = await store.list({ ...NO_FILTERS, group: filters.group });
      return mergeJobs(jobs)
        .filter((job) => matchesFilters(job, { ...filters, group: "" }))
        .sort(compareJobs);
    },

    async setFeedback(id, feedback) {
      const clusters = groupCopies(await store.list(NO_FILTERS));
      const copies = clusters.find((c) => c.some(({ job }) => job.id === id));
      if (!copies) return null;
      await Promise.all(copies.map(({ job }) => store.setFeedback(job.id, feedback)));
      return { ...mergeCopies(copies), feedback };
    },

    async stats() {
      return computeStats(mergeJobs(await store.list(NO_FILTERS)));
    },

    groups: () => store.groups(),
    close: () => store.close(),
  };
}
