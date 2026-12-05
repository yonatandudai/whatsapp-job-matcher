// Express app: JSON API under /api, plus the built React client (if present).
import express from "express";
import fs from "fs";
import path from "path";
import { parseFilters, FEEDBACK_VALUES, ValidationError } from "./jobs.js";
import { cleanJob } from "./post-text.js";

export function createApp(store, { clientDir } = {}) {
  const app = express();
  app.use(express.json());

  // Wrap async handlers so rejected promises reach the error handler.
  const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  app.get("/api/health", (req, res) => res.json({ ok: true, store: store.name, readOnly: Boolean(store.readOnly) }));

  app.get(
    "/api/jobs",
    route(async (req, res) => res.json((await store.list(parseFilters(req.query))).map(cleanJob)))
  );

  app.get(
    "/api/stats",
    route(async (req, res) => res.json(await store.stats()))
  );

  app.get(
    "/api/groups",
    route(async (req, res) => res.json(await store.groups()))
  );

  app.patch(
    "/api/jobs/:id/feedback",
    route(async (req, res) => {
      if (store.readOnly) return res.status(403).json({ error: "This dashboard is read-only" });
      const body = req.body ?? {};
      if (!("feedback" in body) || !FEEDBACK_VALUES.includes(body.feedback)) {
        throw new ValidationError('feedback must be "relevant", "not_relevant" or null');
      }
      const job = await store.setFeedback(req.params.id, body.feedback);
      if (!job) return res.status(404).json({ error: "Job not found" });
      res.json(cleanJob(job));
    })
  );

  app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

  // Serve the React build, with client-side routing fallback.
  if (clientDir && fs.existsSync(path.join(clientDir, "index.html"))) {
    app.use(express.static(clientDir));
    app.get("*", (req, res) => res.sendFile(path.join(clientDir, "index.html")));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ValidationError) return res.status(400).json({ error: err.message });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body" });
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  });

  return app;
}
