// Lists a job once per digest, even if it was reposted or posted once per city.
// Uses the dashboard's rules for what counts as the same job.
import { groupCopies, mergeCopies } from "./dashboard/server/merge-jobs.js";

// Takes and returns digest entries: { title, reason, fit_score, text, group,
// timestamp, postedAt }. A returned entry also has the `keys` that identify
// the job (all copies'), and `locations` if it's open in several cities.
export function mergeMatches(matches) {
  const jobs = matches.map((m) => ({
    ...m,
    fitScore: m.fit_score,
    postedAt: m.postedAt ?? "", // missing in matches saved by older versions
    link: (m.text.match(/https?:\/\/\S+/) || [])[0],
  }));
  return groupCopies(jobs).map((copies) => {
    const { fitScore, link, feedback, ...m } = mergeCopies(copies);
    return { ...m, fit_score: fitScore, keys: [...new Set(copies.flatMap((c) => c.keys))] };
  });
}
