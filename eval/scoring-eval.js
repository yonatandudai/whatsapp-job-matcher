// Scoring evaluation: runs the real classifier (rules + local LLM) over a set
// of hand-labeled job postings and reports how well its 1-5 fit scores match.
//
//   npm run eval
//
// Requires Ollama to be running with the model from .env. Takes ~20s per post
// on a laptop CPU. Use it after changing the prompt, the rules, or the model,
// to see whether scoring got better or worse.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { classifyMessage } from "../classifier.js";

const MIN_FIT_SCORE = parseInt(process.env.MIN_FIT_SCORE || "3", 10);
const posts = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "labeled-posts.json"), "utf8"));

// Same format as real postings in the monitored groups.
function toMessage({ title, level, body }) {
  return [`*${title}*`, level ? `Level: ${level}` : "", body || "", "", "Full details:", "https://example.com/job/1"]
    .filter((line, i) => line || i > 2)
    .join("\n");
}

let exact = 0;
let withinOne = 0;
let decisionCorrect = 0;
let scored = 0;
const misses = [];

for (const post of posts) {
  const start = Date.now();
  const result = await classifyMessage(toMessage(post));
  const secs = ((Date.now() - start) / 1000).toFixed(0);

  if (result.error) {
    console.error(`ERROR on "${post.title}": ${result.errorMessage} - is Ollama running?`);
    process.exit(1);
  }

  // "filtered" posts must be dropped by the rules (never sent to the LLM).
  const filtered = result.fit_score === 0;
  let ok;
  if (post.expected === "filtered") {
    ok = filtered;
    decisionCorrect += ok ? 1 : 0;
  } else {
    scored++;
    const got = result.fit_score;
    if (got === post.expected) exact++;
    if (Math.abs(got - post.expected) <= 1) withinOne++;
    const shouldEmail = post.expected >= MIN_FIT_SCORE;
    ok = result.relevant === shouldEmail;
    decisionCorrect += ok ? 1 : 0;
  }

  const got = filtered ? "filtered" : result.fit_score;
  const mark = got === post.expected ? "OK  " : ok ? "~   " : "MISS";
  if (mark === "MISS") misses.push(post.title);
  console.log(`${mark} expected ${String(post.expected).padEnd(8)} got ${String(got).padEnd(8)} ${secs.padStart(3)}s  ${post.title}`);
}

const pct = (n, d) => `${n}/${d} (${Math.round((100 * n) / d)}%)`;
console.log("\n--- Results ---");
console.log(`Exact score:            ${pct(exact, scored)}`);
console.log(`Score within ±1:        ${pct(withinOne, scored)}`);
console.log(`Email decision correct: ${pct(decisionCorrect, posts.length)}  (MIN_FIT_SCORE=${MIN_FIT_SCORE})`);
if (misses.length) console.log(`Wrong decision on: ${misses.join(", ")}`);
