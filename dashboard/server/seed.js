// Loads the sample jobs into MongoDB (existing jobs and feedback are kept).
//   MONGODB_URI=... npm run seed
import fs from "fs";
import path from "path";
import { createMongoStore } from "./mongo-store.js";

if (!process.env.MONGODB_URI) {
  console.error("Set MONGODB_URI first.");
  process.exit(1);
}

const jobs = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "data", "sample-jobs.json"), "utf8"));
const store = await createMongoStore(process.env.MONGODB_URI);
const inserted = await store.upsertMany(jobs);
console.log(`Inserted ${inserted} new job(s) (${jobs.length - inserted} already existed).`);
await store.close();
