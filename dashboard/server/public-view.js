// Read-only, privacy-safe view of a job store, for the public deployment.
//
// The real postings come from private WhatsApp groups, so the public site
// must never show what identifies the people in them. This wrapper:
//   - returns only an allowlist of fields (no message text, no links),
//   - masks phone numbers, emails and URLs left in titles and AI reasons,
//   - replaces real group names with "Group 1", "Group 2", ...,
//   - replaces message ids (which contain WhatsApp group ids) with hashes,
//   - searches only the fields it shows, so the hidden text can't be probed,
//   - rejects feedback changes.
import crypto from "crypto";
import { matchesFilters } from "./jobs.js";

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+/gi;
const PHONE_LIKE = /\+?\d[\d\s().-]{7,}\d/g;

export function redact(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(EMAIL, "[email]")
    .replace(URL_RE, "[link]")
    // A phone number has at least 9 digits; "2024-2025" or "3-5 years" doesn't.
    .replace(PHONE_LIKE, (m) => (m.replace(/\D/g, "").length >= 9 ? "[phone]" : m));
}

export function publicId(id) {
  return crypto.createHash("sha256").update(String(id)).digest("hex").slice(0, 16);
}

export function createPublicView(store) {
  // Real group name -> alias, in a stable (sorted) order.
  async function aliases() {
    const names = await store.groups();
    return new Map(names.map((name, i) => [name, `Group ${i + 1}`]));
  }

  function toPublicJob(job, alias) {
    const safe = {
      id: publicId(job.id),
      title: redact(job.title),
      group: alias.get(job.group) ?? "Group",
      postedAt: job.postedAt,
      fitScore: job.fitScore,
      reason: redact(job.reason),
      feedback: job.feedback ?? null,
    };
    if (job.level) safe.level = redact(job.level);
    if (job.company) safe.company = redact(job.company);
    return safe;
  }

  return {
    name: store.name,
    readOnly: true,

    async list(filters) {
      const alias = await aliases();
      let group = "";
      if (filters.group) {
        group = [...alias].find(([, a]) => a === filters.group)?.[0];
        if (!group) return [];
      }
      // Search runs on the public fields only, after redaction.
      const jobs = await store.list({ ...filters, group, q: "" });
      return jobs
        .map((job) => toPublicJob(job, alias))
        .filter((job) => matchesFilters(job, { ...filters, group: "", minScore: 1 }));
    },

    async setFeedback() {
      return null; // never reached: the app answers 403 for read-only stores
    },

    async stats() {
      return store.stats(); // counts only
    },

    async groups() {
      return [...(await aliases()).values()];
    },

    async close() {
      await store.close();
    },
  };
}
