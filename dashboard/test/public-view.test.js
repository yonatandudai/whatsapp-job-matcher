import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/app.js";
import { createMemoryStore } from "../server/memory-store.js";
import { createPublicView, redact, publicId } from "../server/public-view.js";

// Fictional data shaped like what dashboard-sync.js stores.
const jobs = [
  {
    id: "false_120363000000000001@g.us_AAA",
    title: "Junior Full Stack Developer",
    group: "Real Group Name B",
    level: "Junior",
    postedAt: "2026-11-02T10:00:00Z",
    fitScore: 5,
    reason: "React + Node match",
    text: "Send CV to dana@example.com or 050-123-4567. Secret phrase: zebra",
    link: "https://example.com/jobs/1",
  },
  {
    id: "false_120363000000000002@g.us_BBB",
    title: "QA Engineer - call 052 765 4321",
    group: "Real Group Name A",
    postedAt: "2026-11-01T10:00:00Z",
    fitScore: 3,
    reason: "Junior QA, 2024-2025 grads welcome",
    text: "Full post text",
  },
];

let server;
let base;

before(async () => {
  server = createApp(createPublicView(createMemoryStore(jobs))).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://localhost:${server.address().port}`;
});

after(() => server.close());

const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json() };
};

test("redact masks emails, links and phone numbers but keeps short number ranges", () => {
  assert.equal(redact("mail dana@example.com"), "mail [email]");
  assert.equal(redact("see https://x.co/a?b=1 now"), "see [link] now");
  assert.equal(redact("call 050-123-4567"), "call [phone]");
  assert.equal(redact("call +972 50 123 4567"), "call [phone]");
  assert.equal(redact("2024-2025 grads, 3-5 years"), "2024-2025 grads, 3-5 years");
});

test("returns only safe fields - no text, link, real id or real group name", async () => {
  const { body } = await get("/api/jobs");
  assert.equal(body.length, 2);
  const serialized = JSON.stringify(body);
  for (const secret of ["Secret phrase", "dana@", "example.com", "Real Group Name", "120363", "@g.us"]) {
    assert.ok(!serialized.includes(secret), `leaked: ${secret}`);
  }
  assert.deepEqual(Object.keys(body[0]).sort(), ["feedback", "fitScore", "group", "id", "level", "postedAt", "reason", "title"]);
  assert.equal(body[0].id, publicId(jobs[0].id));
  assert.equal(body[1].title, "QA Engineer - call [phone]");
});

test("replaces group names with stable aliases and filters by alias", async () => {
  assert.deepEqual((await get("/api/groups")).body, ["Group 1", "Group 2"]);
  // Sorted real names: "...A" -> Group 1, "...B" -> Group 2
  const g2 = (await get("/api/jobs?group=Group%202")).body;
  assert.deepEqual(g2.map((j) => j.title), ["Junior Full Stack Developer"]);
  assert.deepEqual((await get("/api/jobs?group=Real%20Group%20Name%20A")).body, []);
});

test("search covers only the visible fields, so hidden text can't be probed", async () => {
  assert.equal((await get("/api/jobs?q=zebra")).body.length, 0);
  assert.equal((await get("/api/jobs?q=4567")).body.length, 0);
  assert.equal((await get("/api/jobs?q=full%20stack")).body.length, 1);
});

test("is read-only", async () => {
  assert.equal((await get("/api/health")).body.readOnly, true);
  const res = await fetch(`${base}/api/jobs/x/feedback`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ feedback: "relevant" }),
  });
  assert.equal(res.status, 403);
});
