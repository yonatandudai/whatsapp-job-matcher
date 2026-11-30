import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/memory-store.js";

const jobs = [
  { id: "a", title: "Junior React Developer", company: "Acme", group: "G1", postedAt: "2026-11-01T10:00:00Z", fitScore: 5, reason: "Stack match", text: "React" },
  { id: "b", title: "מפתח/ת Node.js", company: "Beta", group: "G2", postedAt: "2026-11-03T10:00:00Z", fitScore: 4, reason: "Backend", text: "Node.js ו-MongoDB" },
  { id: "c", title: "Junior Java Developer", company: "Gamma", group: "G1", postedAt: "2026-11-02T10:00:00Z", fitScore: 4, reason: "Different stack", text: "Java" },
  { id: "d", title: "Senior Engineer", company: "Delta", group: "G2", postedAt: "2026-11-04T10:00:00Z", fitScore: 1, reason: "Too senior", text: "8+ years" },
];

let server;
let base;

before(async () => {
  const app = createApp(createMemoryStore(jobs));
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json() };
};
const patchFeedback = async (id, payload) => {
  const res = await fetch(`${base}/api/jobs/${id}/feedback`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json() };
};

test("lists jobs best fit first, newest first within a score", async () => {
  const { status, body } = await get("/api/jobs");
  assert.equal(status, 200);
  assert.deepEqual(body.map((j) => j.id), ["a", "b", "c", "d"]);
});

test("filters by minimum score and group", async () => {
  assert.deepEqual((await get("/api/jobs?minScore=4")).body.map((j) => j.id), ["a", "b", "c"]);
  assert.deepEqual((await get("/api/jobs?minScore=4&group=G1")).body.map((j) => j.id), ["a", "c"]);
});

test("searches title, company, reason and text - including Hebrew", async () => {
  assert.deepEqual((await get("/api/jobs?q=react")).body.map((j) => j.id), ["a"]);
  assert.deepEqual((await get("/api/jobs?q=gamma")).body.map((j) => j.id), ["c"]);
  assert.deepEqual((await get(`/api/jobs?q=${encodeURIComponent("מפתח")}`)).body.map((j) => j.id), ["b"]);
});

test("rejects invalid filters with 400", async () => {
  for (const qs of ["minScore=9", "minScore=abc", "feedback=maybe"]) {
    const { status, body } = await get(`/api/jobs?${qs}`);
    assert.equal(status, 400, qs);
    assert.match(body.error, /must be/);
  }
});

test("records feedback and filters by it", async () => {
  const { status, body } = await patchFeedback("c", { feedback: "not_relevant" });
  assert.equal(status, 200);
  assert.equal(body.feedback, "not_relevant");

  assert.deepEqual((await get("/api/jobs?feedback=not_relevant")).body.map((j) => j.id), ["c"]);
  assert.ok(!(await get("/api/jobs?feedback=unrated")).body.some((j) => j.id === "c"));

  const stats = (await get("/api/stats")).body;
  assert.equal(stats.notRelevant, 1);
  assert.equal(stats.total, 4);

  // null clears it again
  assert.equal((await patchFeedback("c", { feedback: null })).body.feedback, null);
});

test("validates feedback requests", async () => {
  assert.equal((await patchFeedback("a", { feedback: "great" })).status, 400);
  assert.equal((await patchFeedback("a", {})).status, 400);
  assert.equal((await patchFeedback("a", "{not json")).status, 400);
  assert.equal((await patchFeedback("missing", { feedback: "relevant" })).status, 404);
});

test("returns stats by score and the list of groups", async () => {
  const stats = (await get("/api/stats")).body;
  assert.deepEqual(stats.byScore, { 1: 1, 2: 0, 3: 0, 4: 2, 5: 1 });
  assert.deepEqual((await get("/api/groups")).body, ["G1", "G2"]);
});

test("unknown API routes return JSON 404", async () => {
  const { status, body } = await get("/api/nope");
  assert.equal(status, 404);
  assert.equal(body.error, "Not found");
});
