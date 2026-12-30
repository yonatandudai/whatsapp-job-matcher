import "dotenv/config";

import fs from "fs";
import path from "path";
import wwebjs from "whatsapp-web.js";
import qrcode from "qrcode-terminal";

import { classifyMessage } from "./classifier.js";
import { sendJobEmail, sendDigestEmail } from "./mailer.js";
import { mergeMatches } from "./digest-merge.js";
import { openSentJobs } from "./sent-jobs.js";
import { listGroups, messageKey } from "./wa-groups.js";
import { toDashboardJob, shouldSync, syncToDashboard } from "./dashboard-sync.js";

const { Client, LocalAuth } = wwebjs;

const TARGET_GROUP_NAMES = (process.env.TARGET_GROUP_NAMES || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const DIGEST_INTERVAL_MINUTES = parseInt(process.env.DIGEST_INTERVAL_MINUTES || "60", 10);

const SEEN_FILE = path.join(import.meta.dirname,"seen-messages.json");
let seenIds = new Set();
if (fs.existsSync(SEEN_FILE)) {
  try {
    seenIds = new Set(JSON.parse(fs.readFileSync(SEEN_FILE, "utf8")));
  } catch (_) {
    seenIds = new Set();
  }
}

function markSeen(id) {
  seenIds.add(id);
  // keep file from growing forever - cap at last 5000 ids
  const arr = Array.from(seenIds).slice(-5000);
  fs.writeFileSync(SEEN_FILE, JSON.stringify(arr));
}

let pendingDigest = [];

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: ".wwebjs_auth" }),
  puppeteer: { headless: true, args: ["--no-sandbox"] },
});

client.on("qr", (qr) => {
  console.log("Scan this QR code with WhatsApp (Linked Devices > Link a Device):\n");
  qrcode.generate(qr, { small: true });
});

// group id -> group name, for the target groups. Resolved once on "ready" so
// incoming messages can be matched by chat id, without msg.getChat() (which
// fetches group metadata over the network on every message and can hang).
const targetGroups = new Map();

client.on("ready", async () => {
  console.log("WhatsApp client ready.");
  if (TARGET_GROUP_NAMES.length === 0) {
    console.warn(
      "WARNING: TARGET_GROUP_NAMES is empty in .env. Run `npm run list-groups` to find group names."
    );
    return;
  }
  const groups = await listGroups(client);
  for (const name of TARGET_GROUP_NAMES) {
    const g = groups.find((x) => x.name === name);
    if (g) targetGroups.set(g.id, g.name);
    else console.warn(`Group "${name}" not found - check the exact name with \`npm run list-groups\`.`);
  }
  console.log("Monitoring groups:", [...targetGroups.values()].join(", ") || "(none found)");
});

client.on("message", async (msg) => {
  try {
    // id.remote is the chat id; depending on the WhatsApp Web build it's a
    // plain string or a wid object.
    const remote = msg.id.remote?._serialized ?? msg.id.remote;
    const groupName = targetGroups.get(remote);
    if (!groupName) return;
    const key = messageKey(msg);
    if (seenIds.has(key)) return;

    markSeen(key);

    const text = msg.body || "";
    const result = await classifyMessage(text);

    if (shouldSync(result)) {
      await syncToDashboard(toDashboardJob({ key, text, groupName, timestamp: msg.timestamp, result }));
    }

    if (result.relevant) {
      const job = {
        title: result.title,
        reason: result.reason,
        fit_score: result.fit_score,
        text,
        group: groupName,
        timestamp: new Date(msg.timestamp * 1000).toLocaleString(),
        postedAt: new Date(msg.timestamp * 1000).toISOString(),
      };

      console.log(`Match found in "${groupName}": ${job.title}`);

      if (DIGEST_INTERVAL_MINUTES > 0) {
        pendingDigest.push(job);
      } else {
        await sendJobEmail(job);
      }
    }
  } catch (err) {
    console.error("Error processing message:", err.message);
  }
});

client.on("auth_failure", (msg) => console.error("Auth failure:", msg));
client.on("disconnected", (reason) => console.error("Disconnected:", reason));

client.initialize();

if (DIGEST_INTERVAL_MINUTES > 0) {
  setInterval(async () => {
    if (pendingDigest.length === 0) return;
    const toSend = pendingDigest;
    pendingDigest = [];
    try {
      const sentJobs = openSentJobs();
      const jobs = sentJobs.unsent(mergeMatches(toSend));
      if (jobs.length === 0) return; // all emailed recently
      await sendDigestEmail(jobs);
      sentJobs.markSent(jobs);
      console.log(`Sent digest with ${jobs.length} job(s).`);
    } catch (err) {
      console.error("Failed to send digest:", err.message);
      // put them back so they're not lost
      pendingDigest.push(...toSend);
    }
  }, DIGEST_INTERVAL_MINUTES * 60 * 1000);
}
