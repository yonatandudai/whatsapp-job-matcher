// Read-only, privacy-safe view of a job store, for the public deployment.
//
// The postings come from WhatsApp groups. The ones seen so far are automated
// posts from public job boards, so the public site shows them much like the
// email digest does - but with a safety net for anything a person might add:
//   - returns only an allowlist of fields,
//   - masks phone numbers and emails everywhere (links to job pages are kept),
//   - replaces real group names with "Group 1", "Group 2", ...,
//   - replaces message ids (which contain WhatsApp group ids) with hashes,
//   - searches only what it shows (after masking), so nothing hidden can be probed,
//   - rejects feedback changes.
import crypto from "crypto";
import { matchesFilters } from "./jobs.js";

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const URL_RE = /(\bhttps?:\/\/\S+|\bwww\.\S+)/gi;
const PHONE_LIKE = /\+?\d[\d\s().-]{7,}\d/g;

function maskContacts(s) {
  return s
    .replace(EMAIL, "[email]")
    // A phone number has at least 9 digits; "2024-2025" or "3-5 years" doesn't.
    .replace(PHONE_LIKE, (m) => (m.replace(/\D/g, "").length >= 9 ? "[phone]" : m));
}

// Masks phone numbers and emails, leaving links intact (long ids inside a
// link, like an App Store app id, aren't phone numbers).
export function redact(value) {
  if (typeof value !== "string") return value;
  return value
    .split(URL_RE)
    .map((part, i) => (i % 2 === 1 ? part : maskContacts(part))) // odd parts are the URLs
    .join("");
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
    if (job.text) safe.text = redact(job.text);
    if (job.link) safe.link = job.link;
    if (job.locations) safe.locations = job.locations.map(({ name, link }) => ({ name: redact(name), link }));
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
      // Search runs on the public fields only, after masking.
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
