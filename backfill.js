// Scans your target groups, classifies each message, and emails a digest of
// matches. Two modes:
//
//   node backfill.js          Manual backfill: each group's unread messages
//                             (or its last BACKFILL_LIMIT if none are unread).
//
//   node backfill.js --daily  Unattended daily run (used by the scheduled
//                             task): recent messages not yet seen, from the
//                             last DAILY_MAX_AGE_DAYS days, regardless of
//                             whether you've read them on your phone. Never
//                             waits for a QR scan - emails you instead.
//
//   node backfill.js --fill-dashboard
//                             One-time fill of the dashboard database with the
//                             last FILL_DAYS days, including messages already
//                             checked before. Saves to MongoDB only: no email,
//                             and seen-messages.json is left alone. Skips
//                             postings already in the database, so it can be
//                             stopped and run again to continue.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import wwebjs from "whatsapp-web.js";
const { Client, LocalAuth } = wwebjs;
import qrcode from "qrcode-terminal";
import { classifyMessage } from "./classifier.js";
import { sendDigestEmail, sendAlertEmail } from "./mailer.js";
import { mergeMatches } from "./digest-merge.js";
import { openSentJobs } from "./sent-jobs.js";
import { listGroups, fetchGroupMessages, messageKey } from "./wa-groups.js";
import {
  toDashboardJob,
  shouldSync,
  syncToDashboard,
  closeDashboardSync,
  dashboardSyncEnabled,
  dashboardJobIds,
} from "./dashboard-sync.js";

const DAILY = process.argv.includes("--daily");
// Set by run-daily.cmd on its retry, so a second connection failure alerts.
const LAST_ATTEMPT = process.argv.includes("--last-attempt");
const FILL = process.argv.includes("--fill-dashboard");

// Fill mode: how far back to go, and how many recent messages to look at per
// group to cover that range.
const FILL_DAYS = parseFloat(process.env.FILL_DAYS || "30");
const FILL_FETCH_LIMIT = parseInt(process.env.FILL_FETCH_LIMIT || "3000", 10);

// Daily and fill runs are long and unattended, so prefix every line with a time.
if (DAILY || FILL) {
  for (const level of ["log", "warn", "error"]) {
    const orig = console[level].bind(console);
    console[level] = (...args) => orig(`[${new Date().toLocaleString("en-GB")}]`, ...args);
  }
}

const TARGET_GROUP_NAMES = (process.env.TARGET_GROUP_NAMES || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// How many messages back to pull per group when NOT using unread-only mode,
// or for a group with 0 unread in unread-only mode.
// WhatsApp Web only has access to whatever history your phone has
// synced/cached - if a group has fewer messages available than this,
// you'll just get however many exist.
const BACKFILL_LIMIT = parseInt(process.env.BACKFILL_LIMIT || "500", 10);

// Manual mode only. If true (default), only fetch each group's actual unread
// messages (however many that is) instead of a fixed BACKFILL_LIMIT. A group
// with 0 unread falls back to its last BACKFILL_LIMIT messages.
const UNREAD_ONLY = process.env.UNREAD_ONLY !== "false";

// Daily mode: how many recent messages to look at per group, and how old a
// message may be. Already-seen messages are skipped, so in practice only
// what arrived since the last run is classified. The age cap stops a first
// daily run (or one after a long gap) from digging up stale postings.
const DAILY_FETCH_LIMIT = parseInt(process.env.DAILY_FETCH_LIMIT || "400", 10);
const DAILY_MAX_AGE_DAYS = parseFloat(process.env.DAILY_MAX_AGE_DAYS || "3");

// Safety net for unattended runs: give up after this long instead of hanging.
const MAX_RUN_HOURS = parseFloat(process.env.MAX_RUN_HOURS || "4");

// Daily mode: give up on connecting to WhatsApp after this long. On
// 2026-11-30 WhatsApp Web hung while loading and the run sat idle for the full
// MAX_RUN_HOURS. Now it exits with code 4, and run-daily.cmd starts one fresh
// attempt (new browser); only a second failure emails an alert.
const CONNECT_TIMEOUT_MINUTES = parseFloat(process.env.CONNECT_TIMEOUT_MINUTES || "15");
const EXIT_CONNECT_TIMEOUT = 4;

// Stop classifying after this many Ollama failures in a row (Ollama down).
const MAX_CONSECUTIVE_ERRORS = 3;

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434/api/generate";

const SEEN_FILE = path.join(import.meta.dirname, "seen-messages.json");
let seenIds = new Set();
if (fs.existsSync(SEEN_FILE)) {
  try {
    seenIds = new Set(JSON.parse(fs.readFileSync(SEEN_FILE, "utf8")));
  } catch (_) {
    seenIds = new Set();
  }
}

function saveSeen() {
  const arr = Array.from(seenIds).slice(-20000);
  fs.writeFileSync(SEEN_FILE, JSON.stringify(arr));
}

// Matches are written to disk as soon as they're found, so an interrupted run
// (crash, Ctrl+C, sleep) doesn't lose them. The next run picks them up and
// includes them in its digest; the file is deleted once the email is sent.
const MATCHES_FILE = path.join(import.meta.dirname, "backfill-matches.json");
function loadPendingMatches() {
  if (!fs.existsSync(MATCHES_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(MATCHES_FILE, "utf8"));
  } catch (_) {
    return [];
  }
}
function savePendingMatches(matches) {
  fs.writeFileSync(MATCHES_FILE, JSON.stringify(matches, null, 2));
}

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: ".wwebjs_auth" }),
  // protocolTimeout: loading hundreds of older messages from your phone can
  // take several minutes; puppeteer's default (3 min) is too short for that.
  puppeteer: { headless: true, args: ["--no-sandbox"], protocolTimeout: 10 * 60 * 1000 },
});

// Always close the WhatsApp browser before exiting - leaving it running
// blocks the next run ("The browser is already running for ...").
let shuttingDown = false;
async function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await Promise.race([
      Promise.allSettled([client.destroy(), closeDashboardSync()]),
      new Promise((r) => setTimeout(r, 15000)),
    ]);
  } catch (_) {
    // already closed / never opened
  }
  process.exit(code);
}

// Send an alert email; never let a failing alert crash the shutdown path.
async function alert(subject, text) {
  console.error(`ALERT: ${subject}`);
  try {
    await sendAlertEmail(subject, text);
  } catch (err) {
    console.error("Could not send alert email:", err.message);
  }
}

if (DAILY) {
  setTimeout(async () => {
    await alert(
      `Daily run stopped after ${MAX_RUN_HOURS} hours`,
      `The daily job scan ran longer than ${MAX_RUN_HOURS} hours and was stopped. ` +
        `Matches found so far are saved and will be included in the next run's email. ` +
        `See logs/daily.log in the project folder for details.`
    );
    await shutdown(3);
  }, MAX_RUN_HOURS * 60 * 60 * 1000).unref();
}

// Daily mode: WhatsApp must be ready within CONNECT_TIMEOUT_MINUTES.
let connectTimer = null;
async function connectionFailed(detail) {
  if (started || shuttingDown) return;
  console.error(`Couldn't connect to WhatsApp: ${detail}`);
  if (LAST_ATTEMPT) {
    await alert(
      "Daily run couldn't connect to WhatsApp",
      `The daily job scan couldn't connect to WhatsApp Web, twice in a row (${detail}). ` +
        `Nothing was scanned this time; tomorrow's run will pick up the missed messages ` +
        `(it looks back ${DAILY_MAX_AGE_DAYS} days). If this repeats, run \`npm run list-groups\` ` +
        `in the project folder to check the WhatsApp login. See logs/daily.log for details.`
    );
    await shutdown(3);
  } else {
    console.error("Exiting so the launcher can retry with a fresh browser.");
    await shutdown(EXIT_CONNECT_TIMEOUT);
  }
}
if (DAILY) {
  connectTimer = setTimeout(
    () => connectionFailed(`not ready after ${CONNECT_TIMEOUT_MINUTES} minutes`),
    CONNECT_TIMEOUT_MINUTES * 60 * 1000
  );
  connectTimer.unref();
}

client.on("loading_screen", (percent) => console.log(`Loading WhatsApp Web... ${percent}%`));
client.on("authenticated", () => console.log("WhatsApp session restored."));

client.on("qr", async (qr) => {
  if (DAILY) {
    // Nobody is there to scan it - tell the user and stop.
    await alert(
      "WhatsApp login expired - please re-link",
      "The daily job scan could not log in to WhatsApp: the linked-device session has expired.\n\n" +
        "To fix it, open a terminal in the project folder and run:\n\n" +
        "    npm run list-groups\n\n" +
        "then scan the QR code with WhatsApp on your phone (Settings > Linked devices > Link a device). " +
        "The next daily run will work again after that."
    );
    await shutdown(2);
    return;
  }
  console.log("Scan this QR code with WhatsApp (Linked Devices > Link a Device):\n");
  qrcode.generate(qr, { small: true });
});

client.on("auth_failure", async (msg) => {
  if (DAILY) {
    await alert(
      "WhatsApp login failed",
      `WhatsApp rejected the saved login (${msg}). Run \`npm run list-groups\` in the project folder and scan the QR code again.`
    );
  } else {
    console.error("Auth failure:", msg);
  }
  await shutdown(2);
});

client.on("disconnected", (reason) => console.error("WhatsApp disconnected:", reason));

async function ollamaIsUp() {
  try {
    const base = new URL(OLLAMA_URL).origin;
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(10000) });
    return res.ok;
  } catch (_) {
    return false;
  }
}

// If Ollama isn't running, start it ourselves and wait for it.
//
// Needed for the 3 AM run: after Windows restarts for an update, the laptop
// can go back to sleep before Windows launches its startup apps, so Ollama
// may not be running yet when the task wakes the machine. (Happened on
// 2026-11-15: the scan checked at 3:01, Windows started Ollama at 3:06.)
//
// We start the server binary (`ollama.exe serve`) directly, not the tray app
// ("ollama app.exe"): launched hidden from a background process, the tray
// app's own server child died immediately, while `serve` comes up in seconds.
// The tray app attaches to an already-running server when it starts later.
const OLLAMA_EXE_PATH =
  process.env.OLLAMA_EXE_PATH ||
  path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama", "ollama.exe");
const OLLAMA_START_WAIT_SECONDS = 180;

async function ensureOllama() {
  if (await ollamaIsUp()) return true;

  if (!fs.existsSync(OLLAMA_EXE_PATH)) {
    console.warn(`Ollama isn't running and wasn't found at ${OLLAMA_EXE_PATH} - can't start it.`);
    return false;
  }
  console.log("Ollama isn't running - starting it...");
  try {
    // Detached so the server keeps running after this scan exits.
    spawn(OLLAMA_EXE_PATH, ["serve"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } catch (err) {
    console.warn("Could not start Ollama:", err.message);
    return false;
  }

  const deadline = Date.now() + OLLAMA_START_WAIT_SECONDS * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 5000));
    if (await ollamaIsUp()) {
      console.log("Ollama is up.");
      return true;
    }
  }
  return false;
}

// WhatsApp Web can fire "ready" more than once (e.g. when the page reloads
// while syncing). Without this guard, a second copy of the loop starts in
// parallel and both compete for Ollama.
let started = false;

client.on("ready", async () => {
  if (started) return;
  started = true;
  clearTimeout(connectTimer);
  try {
    await run();
    await shutdown(0);
  } catch (err) {
    console.error("Run failed:", err.stack || err.message);
    if (DAILY) {
      await alert("Daily run failed", `The daily job scan crashed:\n\n${err.stack || err.message}\n\nSee logs/daily.log for details.`);
    }
    await shutdown(1);
  }
});

async function run() {
  console.log(`Connected. Starting ${DAILY ? "daily scan" : FILL ? "dashboard fill" : "backfill"}...`);
  console.log("(This only reads messages - it will not mark them as read.)\n");

  if (TARGET_GROUP_NAMES.length === 0) {
    throw new Error("TARGET_GROUP_NAMES is empty in .env - run `npm run list-groups` first.");
  }

  if (!(await ensureOllama())) {
    const text =
      `Ollama isn't reachable at ${OLLAMA_URL}, and starting it automatically didn't work ` +
      `(waited ${OLLAMA_START_WAIT_SECONDS / 60} minutes), so no messages could be classified. ` +
      `Nothing was marked as seen - the next run will pick these messages up. ` +
      `Check that Ollama opens normally (it sits in the system tray), and see logs/daily.log.`;
    if (DAILY) await alert("Ollama not running - daily scan skipped", text);
    else console.error(text);
    return;
  }

  const groups = await listGroups(client);
  if (FILL) return fillDashboard(groups);

  const allMatches = loadPendingMatches();
  if (allMatches.length > 0) {
    console.log(`Resuming: ${allMatches.length} match(es) saved from an interrupted run will be included.\n`);
  }

  const minTimestamp = DAILY ? Date.now() / 1000 - DAILY_MAX_AGE_DAYS * 86400 : 0;
  let consecutiveErrors = 0;
  let ollamaFailed = false;
  let classified = 0;

  for (const groupName of TARGET_GROUP_NAMES) {
    if (ollamaFailed) break;
    const group = groups.find((g) => g.name === groupName);
    if (!group) {
      console.warn(`Group "${groupName}" not found - skipping. (Run \`npm run list-groups\` to check the exact name.)`);
      continue;
    }

    let limit = BACKFILL_LIMIT;
    if (DAILY) {
      limit = DAILY_FETCH_LIMIT;
      console.log(`Fetching recent messages from "${groupName}" (last ${DAILY_MAX_AGE_DAYS} days, up to ${limit})...`);
    } else if (UNREAD_ONLY && group.unreadCount > 0) {
      limit = group.unreadCount;
      console.log(`"${groupName}" has ${limit} unread message(s). Fetching...`);
    } else if (UNREAD_ONLY) {
      // Nothing unread here - fall back to recent history so the group
      // still gets scanned instead of skipped.
      console.log(`No unread messages in "${groupName}" - scanning its last ${limit} messages instead...`);
    } else {
      console.log(`Fetching up to ${limit} messages from "${groupName}"...`);
    }

    const fetched = await fetchGroupMessages(client, group.id, limit);
    const messages = fetched.filter(
      (m) => !seenIds.has(messageKey(m)) && (m.timestamp || 0) >= minTimestamp
    );
    console.log(`  Got ${fetched.length} messages, ${messages.length} new. Classifying...`);

    let matchCount = 0;
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const id = messageKey(msg);
      const text = msg.body || "";
      const result = await classifyMessage(text);

      if (result.error) {
        // Not judged - leave it unseen so the next run retries it.
        consecutiveErrors++;
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          ollamaFailed = true;
          const note =
            `Ollama failed ${MAX_CONSECUTIVE_ERRORS} times in a row (last error: ${result.errorMessage}). ` +
            `Stopped classifying; unprocessed messages will be retried on the next run.`;
          console.error(note);
          if (DAILY) await alert("Ollama errors - daily scan stopped early", note);
          break;
        }
        continue;
      }
      consecutiveErrors = 0;
      classified++;

      // Save every scored posting (not only matches) for the dashboard, if enabled.
      if (shouldSync(result)) {
        await syncToDashboard(toDashboardJob({ key: id, text, groupName, timestamp: msg.timestamp, result }));
      }

      if (result.relevant) {
        matchCount++;
        allMatches.push({
          title: result.title,
          reason: result.reason,
          fit_score: result.fit_score,
          text,
          group: groupName,
          timestamp: new Date(msg.timestamp * 1000).toLocaleString("en-GB"),
          postedAt: new Date(msg.timestamp * 1000).toISOString(),
        });
        savePendingMatches(allMatches);
        console.log(`  Match: ${result.title || "(untitled)"} (fit ${result.fit_score})`);
      }

      // Mark seen only after classifying, and save every message: each Ollama
      // call takes ~20s+, so an interruption loses at most the one in flight.
      seenIds.add(id);
      saveSeen();

      if ((i + 1) % 10 === 0) {
        console.log(`  ...${i + 1}/${messages.length} processed`);
      }
    }

    console.log(`  Done with "${groupName}": ${matchCount} relevant match(es).\n`);
  }

  saveSeen();
  console.log(`Classified ${classified} message(s) in total.`);

  if (allMatches.length === 0) {
    console.log("No relevant matches found.");
    return;
  }

  // Best fit first across the whole digest, not just within each email.
  const sentJobs = openSentJobs();
  const merged = mergeMatches(allMatches);
  const jobs = sentJobs.unsent(merged).sort((a, b) => (b.fit_score || 0) - (a.fit_score || 0));
  if (jobs.length < merged.length) {
    console.log(`Leaving out ${merged.length - jobs.length} job(s) already emailed recently.`);
  }
  if (jobs.length === 0) {
    fs.rmSync(MATCHES_FILE, { force: true });
    console.log("No new jobs to email.");
    return;
  }
  console.log(`Sending digest email with ${jobs.length} job(s) from ${allMatches.length} total match(es)...`);
  // Gmail digests can get unwieldy if huge - split into chunks of 25.
  const CHUNK = 25;
  for (let i = 0; i < jobs.length; i += CHUNK) {
    const chunk = jobs.slice(i, i + CHUNK);
    await sendDigestEmail(chunk);
    sentJobs.markSent(chunk);
  }
  fs.rmSync(MATCHES_FILE, { force: true }); // sent - don't resend next run
  console.log("Done. Check your inbox.");
}

// The scheduled run starts at 3:00 and needs WhatsApp to itself (one browser
// session per login), so a fill run stops in the 15 minutes before it.
function nearDailyRun(now = new Date()) {
  return now.getHours() === 2 && now.getMinutes() >= 45;
}

async function fillDashboard(groups) {
  if (!dashboardSyncEnabled()) {
    throw new Error("MONGODB_URI isn't set in .env - there's no database to fill.");
  }
  const stored = await dashboardJobIds();
  const minTimestamp = Date.now() / 1000 - FILL_DAYS * 86400;
  console.log(`Filling the dashboard with the last ${FILL_DAYS} days (${stored.size} posting(s) already stored).`);
  console.log("Saves to the database only - no emails, and the daily scan's progress isn't touched.\n");

  let saved = 0;
  let consecutiveErrors = 0;

  for (const groupName of TARGET_GROUP_NAMES) {
    const group = groups.find((g) => g.name === groupName);
    if (!group) {
      console.warn(`Group "${groupName}" not found - skipping.`);
      continue;
    }

    console.log(`Fetching up to ${FILL_FETCH_LIMIT} messages from "${groupName}"...`);
    const fetched = await fetchGroupMessages(client, group.id, FILL_FETCH_LIMIT);
    const inRange = fetched.filter((m) => (m.timestamp || 0) >= minTimestamp);
    const oldest = Math.min(...fetched.map((m) => m.timestamp || Infinity));
    if (fetched.length >= FILL_FETCH_LIMIT && oldest >= minTimestamp) {
      console.warn(`  All ${fetched.length} fetched messages are within range - raise FILL_FETCH_LIMIT to reach further back.`);
    }
    // Newest first, so if the run stops early the most useful postings are in.
    const todo = inRange.filter((m) => !stored.has(messageKey(m))).reverse();
    console.log(`  Got ${fetched.length} messages, ${inRange.length} from the last ${FILL_DAYS} days, ${todo.length} not stored yet.`);

    let groupSaved = 0;
    for (let i = 0; i < todo.length; i++) {
      if (nearDailyRun()) {
        console.log("\nStopping before the 3:00 AM daily run. Run `npm run fill-dashboard` again later to continue.");
        return;
      }
      const msg = todo[i];
      const text = msg.body || "";
      const result = await classifyMessage(text);

      if (result.error) {
        if (++consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          throw new Error(`Ollama failed ${MAX_CONSECUTIVE_ERRORS} times in a row (${result.errorMessage}). Run again to continue.`);
        }
        continue;
      }
      consecutiveErrors = 0;

      if (shouldSync(result)) {
        await syncToDashboard(toDashboardJob({ key: messageKey(msg), text, groupName, timestamp: msg.timestamp, result }));
        if (!dashboardSyncEnabled()) throw new Error("Lost the connection to MongoDB. Run again to continue.");
        saved++;
        groupSaved++;
      }
      if ((i + 1) % 10 === 0) console.log(`  ...${i + 1}/${todo.length} checked, ${groupSaved} saved`);
    }
    console.log(`  Done with "${groupName}": ${groupSaved} posting(s) saved.\n`);
  }

  console.log(`Fill complete: ${saved} posting(s) added to the dashboard.`);
}

console.log("Connecting to WhatsApp...");
client.initialize().catch(async (err) => {
  if (DAILY) return connectionFailed(err.message);
  console.error("Couldn't start WhatsApp:", err.message);
  await shutdown(1);
});
