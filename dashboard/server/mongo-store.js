// MongoDB job store. Same interface as memory-store.js.
import { MongoClient } from "mongodb";
import { compareJobs, computeStats } from "./jobs.js";

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function toMongoQuery({ minScore, group, q, feedback }) {
  const query = { fitScore: { $gte: minScore } };
  if (group) query.group = group;
  if (feedback === "unrated") query.feedback = null; // also matches a missing field
  else if (feedback === "relevant" || feedback === "not_relevant") query.feedback = feedback;
  if (q) {
    const re = { $regex: escapeRegex(q), $options: "i" };
    query.$or = [{ title: re }, { company: re }, { reason: re }, { text: re }];
  }
  return query;
}

// `readOnly` skips index creation, so a database user with read-only rights
// (the public deployment's) can connect.
export async function createMongoStore(uri, dbName = "job-matcher", clientOptions = {}, { readOnly = false } = {}) {
  const client = new MongoClient(uri, clientOptions);
  await client.connect();
  const jobs = client.db(dbName).collection("jobs");
  if (!readOnly) {
    await jobs.createIndex({ id: 1 }, { unique: true });
    await jobs.createIndex({ fitScore: -1, postedAt: -1 });
  }

  const noMongoId = { projection: { _id: 0 } };

  return {
    name: "mongodb",

    async list(filters) {
      const docs = await jobs.find(toMongoQuery(filters), noMongoId).toArray();
      return docs.sort(compareJobs);
    },

    async setFeedback(id, feedback) {
      return jobs.findOneAndUpdate({ id }, { $set: { feedback } }, { ...noMongoId, returnDocument: "after" });
    },

    async stats() {
      const docs = await jobs.find({}, { projection: { _id: 0, fitScore: 1, feedback: 1 } }).toArray();
      return computeStats(docs);
    },

    async groups() {
      return (await jobs.distinct("group")).sort();
    },

    // Ids of all stored jobs (used by the scanner's fill mode to skip them).
    async ids() {
      return jobs.distinct("id");
    },

    // Insert new jobs; existing ones (same id) are left untouched, so user
    // feedback is never overwritten by a re-import.
    async upsertMany(newJobs) {
      if (newJobs.length === 0) return 0;
      const result = await jobs.bulkWrite(
        newJobs.map((job) => ({
          updateOne: { filter: { id: job.id }, update: { $setOnInsert: { feedback: null, ...job } }, upsert: true },
        }))
      );
      return result.upsertedCount;
    },

    async close() {
      await client.close();
    },
  };
}
