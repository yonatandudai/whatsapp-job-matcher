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
    text: "Full details: https://jobs.example.com/1\nApp: https://apps.example.com/app/id6443123456\nSend CV to dana@example.org or 050-123-4567.",
    link: "https://jobs.example.com/1",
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

test("redact masks emails and phone numbers, keeps links and short number ranges", () => {
  assert.equal(redact("mail dana@example.org"), "mail [email]");
  assert.equal(redact("call 050-123-4567"), "call [phone]");
  assert.equal(redact("call +972 50 123 4567"), "call [phone]");
  assert.equal(redact("2024-2025 grads, 3-5 years"), "2024-2025 grads, 3-5 years");
  // A long id inside a link is not a phone number.
  assert.equal(redact("get it: https://apps.example.com/app/id6443123456 now"), "get it: https://apps.example.com/app/id6443123456 now");
});

test("shows the post text and link, with contact details masked", async () => {
  const { body } = await get("/api/jobs");
  assert.equal(body.length, 2);
  const [first] = body;
  assert.equal(first.link, "https://jobs.example.com/1");
  assert.match(first.text, /https:\/\/apps\.example\.com\/app\/id6443123456/);
  assert.match(first.text, /Send CV to \[email\] or \[phone\]\./);
  assert.equal(body[1].title, "QA Engineer - call [phone]");
});

test("never exposes contact details, real ids or real group names", async () => {
  const serialized = JSON.stringify((await get("/api/jobs")).body);
  for (const secret of ["dana@", "050-123-4567", "765 4321", "Real Group Name", "120363", "@g.us"]) {
    assert.ok(!serialized.includes(secret), `leaked: ${secret}`);
  }
  assert.equal((await get("/api/jobs")).body[0].id, publicId(jobs[0].id));
});

test("replaces group names with stable aliases and filters by alias", async () => {
  assert.deepEqual((await get("/api/groups")).body, ["Group 1", "Group 2"]);
  // Sorted real names: "...A" -> Group 1, "...B" -> Group 2
  const g2 = (await get("/api/jobs?group=Group%202")).body;
  assert.deepEqual(g2.map((j) => j.title), ["Junior Full Stack Developer"]);
  assert.deepEqual((await get("/api/jobs?group=Real%20Group%20Name%20A")).body, []);
});

test("search covers the shown text but can't find masked contact details", async () => {
  assert.equal((await get("/api/jobs?q=full%20details")).body.length, 1);
  assert.equal((await get("/api/jobs?q=4567")).body.length, 0);
  assert.equal((await get("/api/jobs?q=dana")).body.length, 0);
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
