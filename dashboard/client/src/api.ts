import type { Feedback, Filters, Job, Stats } from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      message = (await res.json()).error ?? message;
    } catch {
      // response wasn't JSON - keep the status text
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export function fetchJobs(filters: Filters): Promise<Job[]> {
  const params = new URLSearchParams({ minScore: String(filters.minScore) });
  if (filters.group) params.set("group", filters.group);
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.feedback !== "any") params.set("feedback", filters.feedback);
  return request<Job[]>(`/api/jobs?${params}`);
}

export const fetchHealth = () => request<{ ok: boolean; store: "memory" | "mongodb"; readOnly: boolean }>("/api/health");
export const fetchStats = () => request<Stats>("/api/stats");
export const fetchGroups = () => request<string[]>("/api/groups");

export function sendFeedback(id: string, feedback: Feedback): Promise<Job> {
  return request<Job>(`/api/jobs/${encodeURIComponent(id)}/feedback`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ feedback }),
  });
}
