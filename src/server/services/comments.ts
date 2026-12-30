import { and, count, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { findMentions } from "@/lib/mentions";
import { db, type Tx } from "../db";
import { forbidden, notFound } from "../errors";
import { comments, issues, mentions, projects, users } from "../schema";
import { type Actor, canSee, requireActor, visibleTo, writableProject } from "./access";

const bodySchema = z.string().trim().min(1, "Write a comment first.").max(20_000, "That comment is too long.");

/** Stores mentions of people who can see the project, and returns the people who have not been told about this comment yet. */
async function syncMentions(tx: Tx, project: { id: string; private: boolean }, commentId: string, authorId: string, body: string) {
  const handles = findMentions(body).slice(0, 50);
  const people = handles.length
    ? await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(and(inArray(users.handle, handles), canSee(project), ne(users.id, authorId)))
    : [];
  const existing = await tx.select({ userId: mentions.userId }).from(mentions).where(eq(mentions.commentId, commentId));
  const wanted = new Set(people.map((person) => person.id));
  const gone = existing.filter((row) => !wanted.has(row.userId)).map((row) => row.userId);
  if (gone.length)
    await tx.delete(mentions).where(and(eq(mentions.commentId, commentId), inArray(mentions.userId, gone)));
  const known = new Set(existing.map((row) => row.userId));
  const added = people.filter((person) => !known.has(person.id));
  if (added.length) await tx.insert(mentions).values(added.map((person) => ({ commentId, userId: person.id })));
  return added;
}

async function issueContext(tx: Tx, actor: Actor, issueId: string, what = "Issue") {
  const issue = await tx.query.issues.findFirst({ where: eq(issues.id, issueId) });
  if (!issue) throw notFound(what);
  const project = await writableProject(tx, actor, issue.projectId, what);
  return { project, issue: { ref: `${project.key}-${issue.number}`, title: issue.title } };
}

export async function addComment(actor: Actor, issueId: string, rawBody: string) {
  requireActor(actor);
  const body = bodySchema.parse(rawBody);
  return db.transaction(async (tx) => {
    const { project, issue } = await issueContext(tx, actor, issueId);
    const [comment] = await tx.insert(comments).values({ issueId, authorId: actor.id, body }).returning();
    await tx.update(issues).set({ updatedAt: new Date() }).where(eq(issues.id, issueId));
    return { comment, issue, notify: await syncMentions(tx, project, comment.id, actor.id, body) };
  });
}

/** Comments belong to their author. Not even an admin can change someone else's words. */
async function ownComment(tx: Tx, actor: Actor, commentId: string) {
  const comment = await tx.query.comments.findFirst({ where: eq(comments.id, commentId) });
  if (!comment) throw notFound("Comment");
  const context = await issueContext(tx, actor, comment.issueId, "Comment");
  if (comment.authorId !== actor.id) throw forbidden("You can only change your own comments.");
  return { comment, ...context };
}

export async function editComment(actor: Actor, commentId: string, rawBody: string) {
  requireActor(actor);
  const body = bodySchema.parse(rawBody);
  return db.transaction(async (tx) => {
    const { comment, project, issue } = await ownComment(tx, actor, commentId);
    await tx.update(comments).set({ body, editedAt: new Date() }).where(eq(comments.id, commentId));
    return { comment, issue, notify: await syncMentions(tx, project, commentId, actor.id, body) };
  });
}

export async function deleteComment(actor: Actor, commentId: string) {
  requireActor(actor);
  await db.transaction(async (tx) => {
    await ownComment(tx, actor, commentId);
    await tx.delete(comments).where(eq(comments.id, commentId));
  });
}

// --------------------------------------------------------------- mentions

export async function countUnreadMentions(actor: Actor) {
  requireActor(actor);
  const [row] = await db
    .select({ total: count() })
    .from(mentions)
    .innerJoin(comments, eq(comments.id, mentions.commentId))
    .innerJoin(issues, eq(issues.id, comments.issueId))
    .innerJoin(projects, eq(projects.id, issues.projectId))
    .where(and(eq(mentions.userId, actor.id), isNull(mentions.readAt), visibleTo(actor)));
  return row.total;
}

export async function listMentions(actor: Actor) {
  requireActor(actor);
  return db
    .select({
      commentId: comments.id,
      body: comments.body,
      createdAt: comments.createdAt,
      readAt: mentions.readAt,
      authorName: users.name,
      projectKey: projects.key,
      issueNumber: issues.number,
      issueTitle: issues.title,
    })
    .from(mentions)
    .innerJoin(comments, eq(comments.id, mentions.commentId))
    .innerJoin(issues, eq(issues.id, comments.issueId))
    .innerJoin(projects, eq(projects.id, issues.projectId))
    .leftJoin(users, eq(users.id, comments.authorId))
    .where(and(eq(mentions.userId, actor.id), visibleTo(actor)))
    .orderBy(desc(comments.createdAt))
    .limit(50);
}

export async function markMentionsRead(actor: Actor) {
  requireActor(actor);
  await db
    .update(mentions)
    .set({ readAt: new Date() })
    .where(and(eq(mentions.userId, actor.id), isNull(mentions.readAt)));
}
