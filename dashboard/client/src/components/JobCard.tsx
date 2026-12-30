import { useState } from "react";
import type { Feedback, Job } from "../types";

interface Props {
  job: Job;
  onFeedback?: (job: Job, value: Feedback) => void; // omitted when read-only
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function JobCard({ job, onFeedback }: Props) {
  const [expanded, setExpanded] = useState(true); // full post visible, like the email digest
  const meta = [job.company, job.group, formatDate(job.postedAt)].filter(Boolean).join(" · ");
  const hasActions = Boolean(job.text || job.link || onFeedback);

  return (
    <article className={`card score-${job.fitScore}`}>
      <div className="card-top">
        <div className="score" aria-label={`Fit score ${job.fitScore} out of 5`} title={`Fit score ${job.fitScore}/5`}>
          <span className="score-number">{job.fitScore}</span>
          <span className="score-stars" aria-hidden="true">
            {"★".repeat(job.fitScore)}
            <span className="score-stars-empty">{"★".repeat(5 - job.fitScore)}</span>
          </span>
        </div>
        <div className="card-main">
          <h2 className="card-title" dir="auto">
            {job.title}
          </h2>
          <div className="card-meta">{meta}</div>
          <p className="card-reason" dir="auto">
            {job.reason}
          </p>
        </div>
      </div>

      {expanded && job.text && (
        <pre className="card-text" dir="auto">
          {job.text}
        </pre>
      )}

      {hasActions && (
        <div className="card-actions">
          {job.text && (
            <button type="button" className="link-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Hide post" : "Show post"}
            </button>
          )}
          {job.locations
            ? job.locations.map(({ name, link }) => (
                <a key={name} className="link-button" href={link} target="_blank" rel="noreferrer">
                  Open posting: <bdi>{name}</bdi> ↗
                </a>
              ))
            : job.link && (
                <a className="link-button" href={job.link} target="_blank" rel="noreferrer">
                  Open posting ↗
                </a>
              )}
          {onFeedback && (
            <div className="feedback" role="group" aria-label="Was this match relevant?">
              <button
                type="button"
                className={`fb fb-yes ${job.feedback === "relevant" ? "fb-active" : ""}`}
                aria-pressed={job.feedback === "relevant"}
                onClick={() => onFeedback(job, "relevant")}
              >
                👍 Relevant
              </button>
              <button
                type="button"
                className={`fb fb-no ${job.feedback === "not_relevant" ? "fb-active" : ""}`}
                aria-pressed={job.feedback === "not_relevant"}
                onClick={() => onFeedback(job, "not_relevant")}
              >
                👎 Not relevant
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
