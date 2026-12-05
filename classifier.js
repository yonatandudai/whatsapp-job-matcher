import fs from "fs";
import path from "path";
import { matchesFieldsOfInterest } from "./prefilter.js";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434/api/generate";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:7b";

// Set to "false" in .env to disable the keyword pre-filter and send every
// message straight to Ollama (more thorough, but much slower on backfills).
const USE_PREFILTER = process.env.USE_KEYWORD_PREFILTER !== "false";

const FIELDS = process.env.FIELDS_OF_INTEREST ||
  "software engineering, AI/ML, data (analyst/scientist/engineer), automation/RPA";

const PROFILE_PATH = path.join(import.meta.dirname,"candidate-profile.txt");
let CANDIDATE_PROFILE = "";
if (fs.existsSync(PROFILE_PATH)) {
  CANDIDATE_PROFILE = fs.readFileSync(PROFILE_PATH, "utf8").trim();
}

// Below this fit score (1-5), a message is treated as not relevant even if it's
// broadly in the right field. Raise this to be pickier, lower to see more.
const MIN_FIT_SCORE = parseInt(process.env.MIN_FIT_SCORE || "3", 10);

// --- Rule-based checks on the posting's header ---------------------------
// Job posts in these groups follow a fixed format: a "*Title*" line and a
// "Level: Junior|Student|..." line. These rules only look at those two lines,
// never the body, so e.g. "students welcome to apply" in a junior post
// doesn't trigger them.

function postingHeader(text) {
  const firstLine = text.split("\n").find((l) => l.trim()) || "";
  const title = firstLine.replace(/\*/g, "").trim();
  const levelMatch = text.match(/^\s*Level:\s*(.+)$/im);
  const level = levelMatch ? levelMatch[1].trim() : "";
  return { title, level };
}

// Student positions and internships: the candidate has graduated and wants a
// full-time role. Matches "Intern"/"Internship" (not "Internal"), "Student",
// Hebrew סטודנט/ית, מתמחה, התמחות, and future graduation years (below).
const STUDENT_OR_INTERN = /\bintern(ship)?s?\b|\bstudents?\b|סטודנט|מתמח|התמחות/i;

// A graduation year in the future ("Software Development Engineer - 2027")
// means the role is for students who haven't graduated yet. These slipped
// past the word rule above. Only years after the current one count, so a
// past or current year (or any other number) doesn't trigger it.
const YEAR = /(?<!\d)20\d{2}(?!\d)/g;

function hasFutureGradYear(title, now = new Date()) {
  const thisYear = now.getFullYear();
  return (title.match(YEAR) || []).some((y) => Number(y) > thisYear);
}

function isStudentOrInternship({ title, level }, now = new Date()) {
  return /student|intern/i.test(level) || STUDENT_OR_INTERN.test(title) || hasFutureGradYear(title, now);
}

// Junior QA / embedded: the candidate explicitly wants these at junior level,
// but the local model tends to under-score them, so floor them at 3.
const JUNIOR = /junior|entry|ג[׳'’]?וניור/i;
const QA_OR_EMBEDDED = /\bqa\b|\bsdet\b|quality assurance|\bembedded\b|\bfirmware\b|בודק|בודקת|אמבדד|מוטבע/i;

// Manual-only QA is a weaker fit per the profile - let the model score it.
const MANUAL = /\bmanual\b|ידני/i;

function isJuniorQaOrEmbedded({ title, level }) {
  return (JUNIOR.test(level) || JUNIOR.test(title)) && QA_OR_EMBEDDED.test(title) && !MANUAL.test(title);
}

/**
 * Classifies a WhatsApp message as a relevant job posting or not, using a
 * local Ollama model (free, runs on your machine - no API costs).
 * Works across English and Hebrew (or mixed) text.
 * If a candidate-profile.txt is present, scores fit against that specific
 * background instead of just matching broad field keywords.
 * Returns { relevant: boolean, title: string, reason: string, fit_score: number }
 */
async function classifyMessage(text) {
  // Cheap pre-filter #1: skip obviously too-short messages (emojis, "ok", etc.)
  if (!text || text.trim().length < 15) {
    return { relevant: false };
  }

  // Cheap pre-filter #2: skip messages with no field-of-interest signal at
  // all (e.g. hardware/QA/sales/HR postings in a general hi-tech group),
  // avoiding a slow local-model call on postings that are obviously
  // off-topic before we even get to fit-scoring.
  if (USE_PREFILTER && !matchesFieldsOfInterest(text)) {
    return { relevant: false };
  }

  // Cheap pre-filter #3: drop student positions and internships outright,
  // without spending an Ollama call on them.
  const header = postingHeader(text);
  if (isStudentOrInternship(header)) {
    return { relevant: false, fit_score: 0, reason: "Student/internship position (filtered by rule)" };
  }

  // Only a short summary goes into the prompt - the scale below already
  // encodes the candidate's priorities. Passing the full CV made the small
  // local model latch onto its "weaker fit" wording and ignore the scale.
  // CANDIDATE_PROFILE's first line is used as the summary.
  const summary = CANDIDATE_PROFILE
    ? CANDIDATE_PROFILE.split("\n")[0].trim()
    : `Interested in: ${FIELDS}`;
  const profileBlock = `The candidate: ${summary}. Recent BSc Computer Science graduate (2024), about 1 year of experience - junior/entry level.`;

  // The rubric is what makes fit_score meaningful. Without it (and with an
  // example answer containing a concrete score), small local models just copy
  // the example and give every posting the same score.
  const prompt = `You are filtering messages from hi-tech job WhatsApp groups (English, Hebrew, or mixed) for one specific job seeker.

${profileBlock}

Give the message a fit_score from 1 to 5 using EXACTLY this scale:
5 = Full-Stack, Backend, Frontend or Mobile developer role at junior/entry level, with a stack that overlaps the candidate's (JavaScript/TypeScript, React, React Native, Node.js, Python, MongoDB, SQL), or no stack specified.
4 = A junior/entry-level developer role on a different stack (e.g. Java, .NET, PHP, Go), OR a junior Data Analyst / Data Engineer / AI-ML developer role.
3 = Junior QA role (automation, SDET, or QA Engineer with type unspecified), OR junior embedded software role, OR a junior software role whose details are too vague to judge.
2 = Student-only position that requires being currently enrolled (the candidate already graduated), OR manual-only QA, OR a role requiring roughly 3+ years of experience.
1 = Senior/lead role, non-software role (hardware, sales, HR, marketing), or not a job posting at all (greetings, ads, events, chatter).

Rules:
- Judge ONLY from what the message actually says. Never assume years of experience, stack or requirements that are not written in it. Many postings are just a title, a level and a link - that is normal; score them by the title and level.
- A posting marked Junior/entry level for embedded software or QA automation is a 3, not lower - the candidate explicitly wants to see those.

Message:
"""
${text}
"""

Respond ONLY with a JSON object with these keys:
- "title": short job title (plus company if mentioned), or "" if not a job posting
- "fit_score": integer 1-5 from the scale above
- "reason": at most 15 words explaining the score`;


  try {
    const response = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt,
        stream: false,
        format: "json",
        options: { temperature: 0.1 },
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama returned ${response.status}: ${await response.text()}`);
    }

    const data = await response.json();
    const raw = (data.response || "").replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(raw);

    // Relevance is decided here from the score, not by the model.
    const score = Number(parsed.fit_score);
    parsed.fit_score = Number.isFinite(score) ? score : 0;
    if (isJuniorQaOrEmbedded(header) && parsed.fit_score < 3) {
      parsed.fit_score = 3;
      parsed.reason = "Junior QA/embedded role (score raised to 3 by rule)";
    }
    parsed.relevant = parsed.fit_score >= MIN_FIT_SCORE;
    return parsed;
  } catch (err) {
    if (err.message && err.message.includes("fetch failed")) {
      console.error(
        "Could not reach Ollama. Is it running? Start it with `ollama serve` " +
          `(or just open the Ollama app), and make sure you've pulled the model: ` +
          `\`ollama pull ${OLLAMA_MODEL}\``
      );
    } else {
      console.error("Classifier error:", err.message);
    }
    // error: true tells callers this message was NOT actually judged, so it
    // shouldn't be marked as seen - it should be retried on the next run.
    return { relevant: false, error: true, errorMessage: err.message };
  }
}

export { classifyMessage, postingHeader, isStudentOrInternship, isJuniorQaOrEmbedded };

