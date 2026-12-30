/** [#390] The Career screen's tabs, shared with the old Personal and Client work deep links. */
export const CAREER_TABS = ["job", "jobs", "cv"] as const;
export type CareerTab = (typeof CAREER_TABS)[number];
export const careerTabOf = (v: unknown): CareerTab | null => (v === "job" || v === "jobs" || v === "cv" ? v : null);
