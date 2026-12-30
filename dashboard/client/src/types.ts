export type Feedback = "relevant" | "not_relevant" | null;
export type FeedbackFilter = "any" | "unrated" | "relevant" | "not_relevant";

export interface Job {
  id: string;
  title: string;
  company?: string;
  group: string;
  level?: string;
  postedAt: string;
  fitScore: number;
  reason: string;
  text?: string; // hidden by the public read-only view
  link?: string;
  locations?: { name: string; link: string }[]; // set when the job is open in several cities
  feedback: Feedback;
}

export interface Stats {
  total: number;
  byScore: Record<string, number>;
  relevant: number;
  notRelevant: number;
  unrated: number;
}

export interface Filters {
  minScore: number;
  group: string;
  q: string;
  feedback: FeedbackFilter;
}
