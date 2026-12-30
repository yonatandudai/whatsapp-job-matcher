# WhatsApp Job Matcher

A Node.js service that reads hi-tech job groups on WhatsApp, scores every
posting against my CV with a **local LLM**, and emails me a ranked digest
of the jobs worth applying to — every morning, unattended.

**Live dashboard:** https://whatsapp-job-matcher-demo.onrender.com — real
postings from the nightly scan, with personal details hidden. (Free hosting:
the first load after a quiet period takes up to a minute while the server wakes up.)

I built it because the job groups I follow post hundreds of messages a week
in Hebrew and English, and most of them aren't relevant to a junior
full-stack developer. Reading them all by hand wasn't sustainable.

## What it does

- Reads messages from chosen WhatsApp groups (read-only, through WhatsApp Web).
- Filters and scores each posting from 1 to 5 for fit with my background.
- Every night at 3:00 AM, wakes the laptop, scans what's new, and emails a
  digest sorted best fit first. A job that gets reposted isn't emailed again
  for 30 days.
- If something breaks (WhatsApp login expired, the model isn't running, a
  crash), it emails an alert instead of failing silently.
- A **web dashboard** (React + Node.js + MongoDB) to browse matches, filter
  them, and mark each one relevant or not — see [Dashboard](#dashboard).

Example digest entry:

> **Junior Full Stack Developer ⭐⭐⭐⭐⭐**
> Group: Junior dev jobs · 30.10.2026 15:40
> *Full-stack role at junior level, stack matches (React, Node.js, MongoDB).*

## How it works

```mermaid
flowchart LR
    WA[WhatsApp groups] -->|whatsapp-web.js / Puppeteer| F[Fetch new messages]
    F --> K{Keyword pre-filter}
    K -->|no field signal| X[Skip]
    K --> R{Header rules}
    R -->|student / internship| X
    R --> L[Local LLM - Ollama qwen2.5:7b<br/>1-5 fit score on a fixed scale]
    L --> P[Rule floor: junior QA / embedded ≥ 3]
    P --> D{score ≥ MIN_FIT_SCORE?}
    D -->|yes| E[Ranked email digest]
    D -->|no| X
```

Three stages, cheapest first:

1. **Keyword pre-filter** ([prefilter.js](prefilter.js)) — instant regexes in
   English and Hebrew. Drops messages with no software / data / AI signal at all.
2. **Header rules** ([classifier.js](classifier.js)) — postings follow a
   fixed `*Title*` / `Level: X` format, so deterministic rules handle the
   clear-cut cases: student and internship positions are dropped without an
   LLM call.
3. **LLM scoring** — the remaining postings go to a local model with an
   explicit 1–5 scale derived from my target roles. Relevance is decided in
   code from the score, not by the model.

Everything runs locally: no paid API, and message content never leaves the machine.

## Engineering challenges

Real problems I hit while running this, and how I fixed them:

**Every message looked like a duplicate.** A 1,000-message scan finished in
under a minute with zero matches. The "already seen" file contained a single
entry: `[null]`. A WhatsApp Web update had minified the field the library
uses for message IDs (`id._serialized` → `$1`), so every message got the
same `undefined` key. Fix: build the key from fields that are still plain
(`fromMe`, `remote`, `id`), and throw if none are usable instead of silently
collapsing them ([wa-groups.js](wa-groups.js), with
[tests](test/message-key.test.js)).

**The LLM gave every job 3 stars.** A digest of 25 jobs scored 3/5 across the
board — including ones whose own explanation said "not a good fit". The
prompt's example answer contained `"fit_score": 3`, and the 7B model copied
it. Fix: remove concrete example values, define every score on an explicit
scale, decide relevance in code, and replace the full CV in the prompt with
a one-line summary (the model latched onto "weaker fit" wording in the CV).
Measured on a labeled set — see [Testing](#testing).

**One bad group crashed the whole listing.** The library's `getChats()`
fetches metadata for every group with `Promise.all`, so one failing request
(common right after linking a device) rejected everything with a cryptic
`r: r` error. Fix: read the already-loaded in-memory chat collection instead,
and fetch messages by chat ID without the metadata round-trip.

**The 3 AM run woke up before its model did.** Windows had restarted for an
update and gone back to sleep before launching startup apps, so Ollama
wasn't running when the scheduled task woke the machine. Fix: the run starts
the Ollama server itself (`ollama serve`, detached) and waits for it — the
tray app turned out not to work when launched from a background process.

**Making an unattended job trustworthy.** Progress is saved after every
message and matches are written to disk as they're found, so a crash or
sleep loses nothing. Messages are only marked as seen after they were
actually classified (an LLM error leaves them for the next run). The run
has a 4-hour watchdog, always closes its headless browser (a leftover one
blocks the next run), and emails an alert for anything that needs a human.

## Testing

```bash
npm test        # unit tests (Node's built-in test runner), also run in CI
npm run eval    # scoring evaluation against the local LLM
```

- **Unit tests** ([test/](test/)) cover the keyword pre-filter (English and
  Hebrew), the header rules, and message-key generation — including
  regressions for the bugs above.
- **Scoring evaluation** ([eval/](eval/)) runs the real classifier over 20
  hand-labeled postings and reports exact-score accuracy, accuracy within ±1,
  and whether the email/skip decision was right.

Latest evaluation (qwen2.5:7b on a laptop CPU, `MIN_FIT_SCORE=3`):

| Metric | Result |
|---|---|
| Correct email / skip decision | **20/20 (100%)** |
| Exact fit score | 16/18 (89%) |
| Fit score within ±1 | 18/18 (100%) |

The eval earns its keep: its first run scored 19/20, and the one miss was a
"Manual QA Tester" posting pushed up to 3 by the junior-QA rule. That rule
now excludes manual QA, with a [unit test](test/header-rules.test.js) to
keep it that way. For comparison, before the scoring rework every posting
in a real digest got the same 3/5 score.

## Dashboard

[`dashboard/`](dashboard/) is a full-stack web app for the matches:

- **Frontend:** React + TypeScript (Vite) — job cards with fit scores,
  filters (minimum score, group, free-text search including Hebrew, feedback
  status), "relevant / not relevant" feedback with optimistic updates, and
  right-to-left rendering for Hebrew postings.
- **Backend:** Express REST API — `GET /api/jobs` with validated filters,
  `PATCH /api/jobs/:id/feedback`, `GET /api/stats`, `GET /api/groups`.
- **Storage:** behind a small store interface with two implementations —
  **MongoDB** when `MONGODB_URI` is set, and an **in-memory store** seeded
  with sample data otherwise. The nightly scan writes every scored posting to
  MongoDB Atlas ([dashboard-sync.js](dashboard-sync.js)). `npm run fill-dashboard`
  back-fills the last 30 days once (database only, no email, resumable).
- **One card per job:** the groups repost jobs, and post one copy per city.
  [merge-jobs.js](dashboard/server/merge-jobs.js) merges the copies when jobs
  are read (stored data is unchanged): the card links to each city's posting,
  and feedback applies to every copy. The email digest uses the same rules.
- **Privacy-safe public mode:** the postings come from WhatsApp groups, so the
  public deployment (`PUBLIC_MODE=true`) wraps the store in a read-only view
  ([public-view.js](dashboard/server/public-view.js)). It returns only an
  allowlist of fields, masks phone numbers and emails (while keeping links to
  job pages intact), replaces group names with aliases and message ids with
  hashes, searches only what it shows so masked details can't be probed, and
  connects with a read-only database user.
- **Tests:** API tests run the real Express app over HTTP, including checks
  that planted contact details never appear in public responses
  ([dashboard/test/](dashboard/test/)); CI also type-checks and builds the client.

```bash
cd dashboard
npm install && npm run build   # installs and builds the React client too
npm start                      # http://localhost:3001

# development: API with auto-reload + Vite dev server with hot reload
npm run dev                    # terminal 1
cd client && npm run dev       # terminal 2 -> http://localhost:5173
```

Deployment: [render.yaml](render.yaml) deploys it as one free Render web
service (API + built client) in public mode, reading from MongoDB Atlas.

## Setup

Requirements: Node.js 20.11+, [Ollama](https://ollama.com), a Gmail account
with an [app password](https://myaccount.google.com/apppasswords).

```bash
npm install
ollama pull qwen2.5:7b
copy .env.example .env                                # fill in Gmail + group names
copy candidate-profile.example.txt candidate-profile.txt   # describe yourself
npm run list-groups                                   # scan the QR code, find exact group names
```

| Command | What it does |
|---|---|
| `npm run backfill` | One-off scan of each group's unread messages |
| `npm run daily` | The nightly scan: new messages from the last 3 days |
| `npm start` | Live mode: watch for new messages and email an hourly digest |

**Nightly run (Windows):** create a Task Scheduler task that runs
[run-daily.cmd](run-daily.cmd) daily with *Wake the computer to run this
task* and *Run task as soon as possible after a scheduled start is missed*
enabled. Output goes to `logs/daily.log`. Edit the Node path at the top of
the file to match `where node`.

## Limitations

- Uses [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js), an
  unofficial WhatsApp Web client — automating a personal account is outside
  WhatsApp's terms of service. This project is strictly **read-only and for
  personal use**: it never sends anything to any chat.
- WhatsApp Web changes its internals without notice; the workarounds above
  may need updating when it does.
- A 7B model on a laptop CPU takes ~20 s per posting and still makes
  mistakes on edge cases — which is why clear-cut cases are handled by rules
  and scoring is measured, not assumed.

## Built with

Node.js · whatsapp-web.js / Puppeteer · Ollama (qwen2.5:7b) · Nodemailer ·
Windows Task Scheduler. Developed with Claude Code as an AI pair programmer.
