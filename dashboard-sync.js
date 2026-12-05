// Optional: saves every scored posting to MongoDB so the dashboard
// (dashboard/) can show your real jobs. Enabled only when MONGODB_URI is set
// in .env. If MongoDB is unreachable, the scan carries on exactly as before
// (email digest unaffected) and saving is switched off for the rest of the run.
import { postingHeader } from "./classifier.js";

let storePromise = null;
let disabled = !process.env.MONGODB_URI;

async function getStore() {
  if (!storePromise) {
    // Imported lazily: the MongoDB driver is a dashboard dependency, and only
    // needed when this feature is on.
    storePromise = import("./dashboard/server/mongo-store.js").then(({ createMongoStore }) =>
      createMongoStore(process.env.MONGODB_URI, "job-matcher", { serverSelectionTimeoutMS: 5000 })
    );
  }
  return storePromise;
}

// Builds the dashboard's job document from a classified WhatsApp message.
export function toDashboardJob({ key, text, groupName, timestamp, result }) {
  const header = postingHeader(text);
  const link = (text.match(/https?:\/\/\S+/) || [null])[0];
  return {
    id: key,
    title: result.title || header.title || "(untitled)",
    group: groupName,
    level: header.level,
    postedAt: new Date(timestamp * 1000).toISOString(),
    fitScore: result.fit_score,
    reason: result.reason || "",
    text,
    ...(link ? { link } : {}),
  };
}

// Only postings the LLM actually scored (1-5) are worth showing; rule-filtered
// ones (student/internship, fit 0) and unjudged ones are skipped.
export function shouldSync(result) {
  return !result.error && Number.isInteger(result.fit_score) && result.fit_score >= 1;
}

export async function syncToDashboard(job) {
  if (disabled) return;
  try {
    const store = await getStore();
    await store.upsertMany([job]);
  } catch (err) {
    disabled = true;
    console.warn(
      `Dashboard sync off for this run - couldn't save to MongoDB (${err.message}). ` +
        `Is the MongoDB service running? The scan and email digest are not affected.`
    );
  }
}

// False if MONGODB_URI isn't set, or saving failed earlier in this run.
export function dashboardSyncEnabled() {
  return !disabled;
}

// Ids already stored, so a fill run can skip them. Throws if MongoDB is unreachable.
export async function dashboardJobIds() {
  return new Set(await (await getStore()).ids());
}

export async function closeDashboardSync() {
  if (!storePromise) return;
  try {
    await (await storePromise).close();
  } catch (_) {
    // connection never opened
  }
}
