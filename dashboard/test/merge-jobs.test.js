import { test } from "node:test";
import assert from "node:assert/strict";
import { createMergedStore, mergeJobs } from "../server/merge-jobs.js";
import { createMemoryStore } from "../server/memory-store.js";
import { createPublicView } from "../server/public-view.js";
import { cleanJob } from "../server/post-text.js";

const ALL = { minScore: 1, group: "", q: "", feedback: "any" };

// Shaped like the two job boards' posts (fictional companies and links).
function cityPost(id, city, day, extra = {}) {
  const link = `https://jobs.example.com/data/${city}`;
  return {
    id, title: "Data Engineer", group: "G1", postedAt: `2026-12-${day}T10:00:00Z`, fitScore: 4, reason: `from ${id}`, link,
    text: `\u200e*Data Engineer* / Acme\n\n_${city}_ | _Data_\n\n- \u200e2 years of Python\n- B.Sc.\n\n${link}\n\n*Promo ${id}*`,
    ...extra,
  };
}
function linkPost(id, n, day, extra = {}) {
  const link = `https://board.example.com/job/${n}?utm_source=${id}`;
  return {
    id, title: "Backend Developer", group: "G1", postedAt: `2026-12-${day}T10:00:00Z`, fitScore: 4, reason: "r", link,
    text: `*Backend Developer*\nLevel: Junior\nTel Aviv\n\n${link}\n\nstatus ${id}`,
    ...extra,
  };
}

test("merges one job posted per city, keeping a link for each city", () => {
  const merged = mergeJobs([cityPost("a", "Netanya", 20), cityPost("b", "Haifa", 21), cityPost("c", "Haifa", 10)]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, "b"); // newest
  assert.deepEqual(merged[0].locations, [
    { name: "Haifa", link: "https://jobs.example.com/data/Haifa" },
    { name: "Netanya", link: "https://jobs.example.com/data/Netanya" },
  ]);
});

test("merges reposts of the same link, ignoring tracking codes", () => {
  const merged = mergeJobs([linkPost("a", 1, 20), linkPost("b", 1, 21)]);
  assert.deepEqual(merged.map((j) => j.id), ["b"]);
  assert.equal(merged[0].locations, undefined);
});

test("keeps different jobs apart", () => {
  // Same title and city but another link, and no company to tell them apart.
  assert.equal(mergeJobs([linkPost("a", 1, 20), linkPost("b", 2, 21)]).length, 2);
  // Same title and company, different requirements.
  const other = cityPost("b", "Haifa", 21);
  other.text = other.text.replace("2 years of Python", "8 years of Java");
  assert.equal(mergeJobs([cityPost("a", "Netanya", 20), other]).length, 2);
});

test("a link to the board's own page doesn't make two jobs the same", () => {
  const link = "https://referally.link/#join";
  const a = cityPost("a", "Haifa", 20, { link });
  const b = cityPost("b", "Haifa", 21, { link });
  b.text = b.text.replace("2 years of Python", "8 years of Java");
  assert.equal(mergeJobs([a, b]).length, 2);
});

test("a copy can join two groups of copies", () => {
  const x = cityPost("x", "Haifa", 22);
  const y = cityPost("y", "Netanya", 21);
  y.text = y.text.replace("B.Sc.", "M.Sc.");
  const bridge = cityPost("z", "Haifa", 20, { link: y.link }); // x's requirements, y's link
  assert.equal(mergeJobs([x, y, bridge]).length, 1);
});

test("uses the best score with its own reason, and counts a job once", async () => {
  const store = createMergedStore(
    createMemoryStore([cityPost("a", "Netanya", 20, { fitScore: 5 }), cityPost("b", "Haifa", 21, { fitScore: 2 })])
  );
  const [job] = await store.list({ ...ALL, minScore: 3 });
  assert.equal(job.fitScore, 5);
  assert.equal(job.reason, "from a");
  assert.equal((await store.stats()).total, 1);
  assert.equal((await store.list({ ...ALL, q: "netanya" })).length, 1); // the older copy's city
});

test("feedback applies to every copy and can be cleared", async () => {
  const base = createMemoryStore([cityPost("a", "Netanya", 20), cityPost("b", "Haifa", 21), linkPost("c", 1, 1)]);
  const store = createMergedStore(base);
  assert.equal((await store.setFeedback("b", "relevant")).feedback, "relevant");
  assert.deepEqual((await base.list({ ...ALL, feedback: "relevant" })).map((j) => j.id), ["b", "a"]);
  assert.equal((await store.stats()).relevant, 1);
  await store.setFeedback("b", null);
  assert.equal((await base.list({ ...ALL, feedback: "unrated" })).length, 3);
  assert.equal(await store.setFeedback("missing", "relevant"), null);
});

test("a repost of a rated job keeps the rating", () => {
  const [job] = mergeJobs([linkPost("a", 1, 20, { feedback: "not_relevant" }), linkPost("b", 1, 21, { feedback: null })]);
  assert.equal(job.feedback, "not_relevant");
});

test("public view shows locations, masked and without tracking codes", async () => {
  const a = cityPost("a", "Netanya", 20);
  a.link += "?utm_source=wa_1";
  const b = cityPost("b", "Haifa 050-123-4567", 21);
  const store = createPublicView(createMergedStore(createMemoryStore([a, b])));
  const { locations } = cleanJob((await store.list(ALL))[0]);
  assert.equal(locations[0].name, "Haifa [phone]");
  assert.equal(locations[1].link, "https://jobs.example.com/data/Netanya");
});
