// In-memory job store. Used for the public demo (no database needed) and in
// tests. Same interface as the MongoDB store in mongo-store.js.
import { matchesFilters, compareJobs, computeStats } from "./jobs.js";

export function createMemoryStore(jobs = []) {
  const data = jobs.map((job) => ({ feedback: null, ...job }));

  return {
    name: "memory",

    async list(filters) {
      return data
        .filter((job) => matchesFilters(job, filters))
        .sort(compareJobs)
        .map((job) => ({ ...job }));
    },

    async setFeedback(id, feedback) {
      const job = data.find((j) => j.id === id);
      if (!job) return null;
      job.feedback = feedback;
      return { ...job };
    },

    async stats() {
      return computeStats(data);
    },

    async groups() {
      return [...new Set(data.map((j) => j.group))].sort();
    },

    async close() {},
  };
}
