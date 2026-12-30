// Starts the dashboard server.
//
// With MONGODB_URI set: reads jobs from MongoDB (the real, synced postings).
// Without it: runs on an in-memory store seeded with sample data.
// With PUBLIC_MODE=true: wraps the store in the read-only, privacy-safe public
// view (see public-view.js). The public deployment on Render uses this.
import fs from "fs";
import path from "path";
import { createApp } from "./app.js";
import { createMemoryStore } from "./memory-store.js";
import { createMergedStore } from "./merge-jobs.js";
import { createMongoStore } from "./mongo-store.js";
import { createPublicView } from "./public-view.js";

const PORT = Number(process.env.PORT || 3001);
const PUBLIC_MODE = process.env.PUBLIC_MODE === "true";
const SAMPLE_FILE = path.join(import.meta.dirname, "..", "data", "sample-jobs.json");
const CLIENT_DIR = path.join(import.meta.dirname, "..", "client", "dist");

const baseStore = process.env.MONGODB_URI
  ? await createMongoStore(process.env.MONGODB_URI, "job-matcher", {}, { readOnly: PUBLIC_MODE })
  : createMemoryStore(JSON.parse(fs.readFileSync(SAMPLE_FILE, "utf8")));
const mergedStore = createMergedStore(baseStore); // reposts of a job show as one card
const store = PUBLIC_MODE ? createPublicView(mergedStore) : mergedStore;

const app = createApp(store, { clientDir: CLIENT_DIR });
app.listen(PORT, () => {
  console.log(`Dashboard on http://localhost:${PORT} (store: ${store.name}${PUBLIC_MODE ? ", public read-only" : ""})`);
});
