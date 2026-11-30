import { test } from "node:test";
import assert from "node:assert/strict";
import { toDashboardJob, shouldSync } from "../dashboard-sync.js";

const text = "*Junior React Developer*\nLevel: Junior\n\nFull details:\nhttps://example.com/job/42?src=wa\n\nStill open";

test("converts a classified WhatsApp message into a dashboard job", () => {
  const job = toDashboardJob({
    key: "false_group@g.us_ABC",
    text,
    groupName: "Junior dev jobs",
    timestamp: 1795000000,
    result: { relevant: true, title: "Junior React Developer", reason: "Stack match", fit_score: 5 },
  });
  assert.deepEqual(job, {
    id: "false_group@g.us_ABC",
    title: "Junior React Developer",
    group: "Junior dev jobs",
    level: "Junior",
    postedAt: new Date(1795000000 * 1000).toISOString(),
    fitScore: 5,
    reason: "Stack match",
    text,
    link: "https://example.com/job/42?src=wa",
  });
});

test("falls back to the posting's own title and omits a missing link", () => {
  const job = toDashboardJob({
    key: "k",
    text: "*מפתח/ת Node.js*\nLevel: Junior",
    groupName: "G",
    timestamp: 1795000000,
    result: { title: "", reason: "", fit_score: 4 },
  });
  assert.equal(job.title, "מפתח/ת Node.js");
  assert.equal("link" in job, false);
});

test("syncs only postings the LLM actually scored", () => {
  assert.equal(shouldSync({ relevant: true, fit_score: 5 }), true);
  assert.equal(shouldSync({ relevant: false, fit_score: 1 }), true); // low scores still go to the dashboard
  assert.equal(shouldSync({ relevant: false, fit_score: 0 }), false); // student/internship rule
  assert.equal(shouldSync({ relevant: false }), false); // keyword pre-filter skip
  assert.equal(shouldSync({ relevant: false, error: true, fit_score: 3 }), false); // Ollama error
});
