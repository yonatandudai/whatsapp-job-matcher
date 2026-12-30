import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { mergeMatches } from "../digest-merge.js";
import { openSentJobs } from "../sent-jobs.js";

const DAY = 86400 * 1000;
const T0 = Date.parse("2026-12-01T03:00:00Z");
const post = (n, utm) => ({
  title: "Backend Developer", reason: "r", fit_score: 4, group: "G1", timestamp: "",
  text: `*Backend Developer*\n\nhttps://jobs.example.com/${n}?utm_source=${utm}\n\nstatus ${utm}`,
});

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sent-jobs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "sent-jobs.json");
}

test("leaves out a repost for 30 days, then emails it again", (t) => {
  const file = tempFile(t);
  const open = () => openSentJobs({ file, repeatDays: 30 }); // reopened, as in a new run
  const first = mergeMatches([post(1, "a")]);
  assert.equal(open().unsent(first, T0).length, 1);
  open().markSent(first, T0);

  const later = mergeMatches([post(1, "b"), post(2, "b")]);
  assert.deepEqual(open().unsent(later, T0 + 29 * DAY).map((j) => /com\/(\d)/.exec(j.text)[1]), ["2"]);
  assert.equal(open().unsent(later, T0 + 30 * DAY).length, 2);
});

test("a job counts as sent only once marked, and old records are dropped", (t) => {
  const file = tempFile(t);
  const sent = openSentJobs({ file, repeatDays: 30 });
  const [a, b] = [mergeMatches([post(1, "a")]), mergeMatches([post(2, "a")])];
  sent.unsent(a, T0);
  assert.equal(sent.unsent(a, T0).length, 1);
  sent.markSent(a, T0);
  sent.markSent(b, T0 + 40 * DAY);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(file, "utf8"))).length, 1);
});

test("a damaged record file doesn't stop the digest", (t) => {
  const file = tempFile(t);
  fs.writeFileSync(file, "{broken");
  t.mock.method(console, "warn", () => {});
  assert.equal(openSentJobs({ file }).unsent(mergeMatches([post(1, "a")])).length, 1);
});
