// Remembers which jobs were already emailed, so a job that is reposted on a
// later day isn't in the digest again until DIGEST_REPEAT_DAYS have passed.
// (About a third of digest entries were such repeats.)
//
// The file maps a hash of each of a job's keys (see describe() in
// dashboard/server/merge-jobs.js)
// to the time it was emailed. Delete it to start over.
import crypto from "crypto";
import fs from "fs";
import path from "path";

const DEFAULT_FILE = path.join(import.meta.dirname, "sent-jobs.json");
const REPEAT_DAYS = parseFloat(process.env.DIGEST_REPEAT_DAYS || "30");

const hash = (key) => crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);

export function openSentJobs({ file = DEFAULT_FILE, repeatDays = REPEAT_DAYS } = {}) {
  let sent = {};
  if (fs.existsSync(file)) {
    try {
      sent = JSON.parse(fs.readFileSync(file, "utf8")) ?? {};
    } catch (err) {
      console.warn(`Couldn't read ${path.basename(file)} (${err.message}) - earlier jobs may be emailed again.`);
    }
  }
  const isRecent = (time, now) => now - Date.parse(time) < repeatDays * 86400 * 1000;

  return {
    // jobs: entries from mergeMatches(), which carry their `keys`.
    unsent(jobs, now = Date.now()) {
      return jobs.filter((job) => !job.keys.some((k) => isRecent(sent[hash(k)], now)));
    },

    // Call only after the email was sent, so a failed send is retried in full.
    markSent(jobs, now = Date.now()) {
      sent = Object.fromEntries(Object.entries(sent).filter(([, time]) => isRecent(time, now)));
      for (const k of jobs.flatMap((job) => job.keys)) sent[hash(k)] = new Date(now).toISOString();
      fs.writeFileSync(file, JSON.stringify(sent));
    },
  };
}
