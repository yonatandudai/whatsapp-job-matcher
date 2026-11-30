// Starts the dashboard server.
//
// With MONGODB_URI set: reads and writes jobs in MongoDB.
// Without it: runs on an in-memory store seeded with sample data (the public
// demo) - feedback works but resets when the server restarts.
import fs from "fs";
import path from "path";
import { createApp } from "./app.js";
import { createMemoryStore } from "./memory-store.js";
import { createMongoStore } from "./mongo-store.js";

const PORT = Number(process.env.PORT || 3001);
const SAMPLE_FILE = path.join(import.meta.dirname, "..", "data", "sample-jobs.json");
const CLIENT_DIR = path.join(import.meta.dirname, "..", "client", "dist");

const store = process.env.MONGODB_URI
  ? await createMongoStore(process.env.MONGODB_URI)
  : createMemoryStore(JSON.parse(fs.readFileSync(SAMPLE_FILE, "utf8")));

const app = createApp(store, { clientDir: CLIENT_DIR });
app.listen(PORT, () => {
  console.log(`Dashboard on http://localhost:${PORT} (store: ${store.name})`);
});
