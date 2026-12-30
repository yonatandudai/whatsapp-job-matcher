// Display clean-up for posting text, applied to every API response.
//
// The job-board posts in the groups end with the same promo footer (links to
// the board's own apps, "recruiters, register here"), and their links carry
// utm_* tracking codes that identify the source WhatsApp group. Neither is
// part of the job, so the dashboard drops both. The stored text is unchanged.

// A line where the promo footer starts.
const PROMO_START =
  /השקנו אפליקציי|^\s*(🆕|📲)|מגייסים למשרות הייטק|^\s*https?:\/\/(apps\.apple\.com|play\.google\.com)\//;
// "iOS:" / "Android:" label lines right before a store link.
const STORE_LABEL = /^\s*(iOS|Android)\s*:\s*$/i;

export function stripTracking(url) {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(key)) u.searchParams.delete(key);
    }
    return u.toString();
  } catch {
    return url; // not a valid URL - leave it
  }
}

export function cleanPostText(text) {
  if (typeof text !== "string") return text;
  const lines = text.split("\n");
  let end = lines.findIndex((l) => PROMO_START.test(l));
  if (end === -1) end = lines.length;
  while (end > 0 && STORE_LABEL.test(lines[end - 1])) end--;

  return lines
    .slice(0, end)
    .join("\n")
    .replace(/https?:\/\/\S+/g, stripTracking)
    .replace(/\n\s*\n(\s*\n)+/g, "\n\n") // at most one blank line in a row
    .trim();
}

export function cleanJob(job) {
  if (!job) return job;
  const out = { ...job };
  if (out.text) out.text = cleanPostText(out.text);
  if (out.link) out.link = stripTracking(out.link);
  if (out.locations) out.locations = out.locations.map((l) => ({ ...l, link: stripTracking(l.link) }));
  return out;
}
