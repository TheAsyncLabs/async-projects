import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { PRIORITIES, ROLES, STATUSES, TYPES } from "@/lib/constants";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const ts = (name: string) => timestamp(name, { mode: "date", withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();

export const roleEnum = pgEnum("role", ROLES);
export const statusEnum = pgEnum("issue_status", STATUSES);
export const typeEnum = pgEnum("issue_type", TYPES);
export const priorityEnum = pgEnum("issue_priority", PRIORITIES);

// ---------------------------------------------------------------- people

export const users = pgTable("users", {
  id: id(),
  name: text("name"),
  email: text("email").notNull().unique(),
  emailVerified: ts("email_verified"),
  image: text("image"),
  handle: text("handle").notNull().unique(),
  role: roleEnum("role").notNull().default("member"),
  /** Set when an admin removes someone. Their sessions stop working at once. */
  deactivatedAt: ts("deactivated_at"),
  createdAt: createdAt(),
});

export const accounts = pgTable(
  "accounts",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    // Required by the Auth.js adapter. We never store provider tokens.
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] }), index().on(t.userId)],
);

export const sessions = pgTable(
  "sessions",
  {
    sessionToken: text("session_token").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expires: ts("expires").notNull(),
  },
  (t) => [index().on(t.userId)],
);

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: ts("expires").notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

export const invites = pgTable("invites", {
  email: text("email").primaryKey(),
  role: roleEnum("role").notNull().default("member"),
  invitedById: text("invited_by_id").references(() => users.id, { onDelete: "set null" }),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
});

// -------------------------------------------------------------- projects

export const projects = pgTable("projects", {
  id: id(),
  /** Upper-case and never changes, so WEB-12 always means the same issue. */
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** The last issue number handed out. Only ever changed by createIssue. */
  lastIssueNumber: integer("last_issue_number").notNull().default(0),
  /** Only admins and the people in projectMembers can see a private project. */
  private: boolean("private").notNull().default(false),
  archivedAt: ts("archived_at"),
  createdAt: createdAt(),
});

/** Who may open a private project. Empty for projects everyone can see. */
export const projectMembers = pgTable(
  "project_members",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index().on(t.userId)],
);

export const labels = pgTable(
  "labels",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull(),
  },
  (t) => [uniqueIndex("labels_project_name").on(t.projectId, sql`lower(${t.name})`)],
);

export const issues = pgTable(
  "issues",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    /** Always in the same project, and never in a loop. Deleting a parent leaves its sub-issues in place. */
    parentId: text("parent_id").references((): AnyPgColumn => issues.id, { onDelete: "set null" }),
    type: typeEnum("type").notNull().default("task"),
    status: statusEnum("status").notNull().default("todo"),
    priority: priorityEnum("priority").notNull().default("none"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    assigneeId: text("assignee_id").references(() => users.id, { onDelete: "set null" }),
    creatorId: text("creator_id").references(() => users.id, { onDelete: "set null" }),
    /** Order inside a board column; lower is higher up. */
    position: doublePrecision("position").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("issues_project_number").on(t.projectId, t.number),
    index("issues_board").on(t.projectId, t.status, t.position),
    index("issues_assignee").on(t.assigneeId),
    index("issues_parent").on(t.parentId),
  ],
);

export const issueLabels = pgTable(
  "issue_labels",
  {
    issueId: text("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
    labelId: text("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.labelId] }), index().on(t.labelId)],
);

export const comments = pgTable(
  "comments",
  {
    id: id(),
    issueId: text("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
    editedAt: ts("edited_at"),
  },
  (t) => [index().on(t.issueId, t.createdAt)],
);

export const mentions = pgTable(
  "mentions",
  {
    commentId: text("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    readAt: ts("read_at"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.commentId, t.userId] }), index().on(t.userId, t.readAt)],
);

export const attachments = pgTable(
  "attachments",
  {
    id: id(),
    issueId: text("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
    uploaderId: text("uploader_id").references(() => users.id, { onDelete: "set null" }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.issueId)],
);

// ---------------------------------------------------------------- GitHub

/** One repo per project. The same repo may serve several projects. */
export const repoLinks = pgTable(
  "repo_links",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    installationId: bigint("installation_id", { mode: "number" }).notNull(),
    repoId: bigint("repo_id", { mode: "number" }).notNull(),
    repoFullName: text("repo_full_name").notNull(),
    linkedById: text("linked_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.repoId)],
);

export const pullRequests = pgTable(
  "pull_requests",
  {
    id: id(),
    repoId: bigint("repo_id", { mode: "number" }).notNull(),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    author: text("author").notNull(),
    state: text("state", { enum: ["open", "closed"] }).notNull(),
    draft: boolean("draft").notNull().default(false),
    mergedAt: ts("merged_at"),
    githubUpdatedAt: ts("github_updated_at").notNull(),
  },
  (t) => [uniqueIndex("pull_requests_repo_number").on(t.repoId, t.number)],
);

export const issuePullRequests = pgTable(
  "issue_pull_requests",
  {
    issueId: text("issue_id")
      .notNull()
      .references(() => issues.id, { onDelete: "cascade" }),
    pullRequestId: text("pull_request_id")
      .notNull()
      .references(() => pullRequests.id, { onDelete: "cascade" }),
    /** False once the PR stops mentioning the issue; kept so closedIssueAt survives. */
    mentioned: boolean("mentioned").notNull().default(true),
    /** Set the one time this PR moved this issue to Done, so a replay cannot do it again. */
    closedIssueAt: ts("closed_issue_at"),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.pullRequestId] }), index().on(t.pullRequestId)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    deliveryId: text("delivery_id").primaryKey(),
    event: text("event").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [index().on(t.receivedAt)],
);
