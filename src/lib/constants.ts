export const STATUSES = ["todo", "in_progress", "in_review", "done"] as const;
export const TYPES = ["bug", "task", "feature"] as const;
export const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
export const ROLES = ["admin", "member"] as const;

export type Status = (typeof STATUSES)[number];
export type IssueType = (typeof TYPES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type Role = (typeof ROLES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  todo: "Todo",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
};
export const TYPE_LABEL: Record<IssueType, string> = { bug: "Bug", task: "Task", feature: "Feature" };
export const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};

export const LABEL_COLORS = ["#F06B3A", "#E0337A", "#8B5CF6", "#3B82F6", "#14B8A6", "#22A35A", "#D9A514", "#78716C"] as const;

/** Vercel rejects request bodies over 4.5 MB, so uploads stay safely below that. */
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_ISSUE = 20;

/** The Done column only shows the most recent issues; the list shows all of them. */
export const DONE_COLUMN_LIMIT = 50;

/** Issues shown per status on one person's Team status page. */
export const PERSON_STATUS_LIMIT = 50;
