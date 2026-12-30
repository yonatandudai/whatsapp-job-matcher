import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeMatches } from "../digest-merge.js";
import { digestHtml } from "../mailer.js";

const match = (city, day, extra = {}) => ({
  title: "Data Engineer",
  reason: `reason ${city}`,
  fit_score: 4,
  text: `*Data Engineer* / Acme\n\n_${city}_ | _Data_\n\n- 2 years of Python\n- B.Sc.\n\nhttps://jobs.example.com/${city}`,
  group: "G1",
  timestamp: `${day}/12/2026, 10:00:00`,
  postedAt: `2026-12-${day}T10:00:00.000Z`,
  ...extra,
});

test("lists a job posted in two cities once, with both links", () => {
  const jobs = mergeMatches([match("Haifa", 20, { fit_score: 5 }), match("Netanya", 21)]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].timestamp, "21/12/2026, 10:00:00"); // newest copy
  assert.equal(jobs[0].fit_score, 5); // best score, with its reason
  assert.equal(jobs[0].reason, "reason Haifa");

  const html = digestHtml(jobs);
  assert.equal(html.match(/<h3>/g).length, 1);
  assert.match(html, /<b>Haifa:<\/b> https:\/\/jobs\.example\.com\/Haifa/);
  assert.match(html, /<b>Netanya:<\/b> https:\/\/jobs\.example\.com\/Netanya/);
});

test("merges exact reposts, including matches saved without postedAt", () => {
  const old = match("Haifa", 20, { postedAt: undefined });
  const jobs = mergeMatches([old, match("Haifa", 21)]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].locations, undefined);
});

test("leaves a different job alone", () => {
  const other = match("Haifa", 21, { title: "QA", text: "*QA* / Acme\nhttps://jobs.example.com/qa" });
  const jobs = mergeMatches([match("Haifa", 20), other]);
  assert.deepEqual(jobs.map((j) => j.title).sort(), ["Data Engineer", "QA"]);
});
