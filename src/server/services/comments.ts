import { and, count, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { findMentions } from "@/lib/mentions";
import { db, type Tx } from "../db";
import { forbidden, notFound } from "../errors";
import { comments, issues, mentions, projects, users } from "../schema";
import { type Actor, requireActor, writableProject } from "./access";

const bodySchema = z.string().trim().min(1, "Write a comment first.").max(20_000, "That comment is too long.");

/** Stores mentions and returns the people who have not been told about this comment yet. */
async function syncMentions(tx: Tx, commentId: string, authorId: string, body: string) {
  const handles = findMentions(body).slice(0, 50);
  const people = handles.length
    ? await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(and(inArray(users.handle, handles), isNull(users.deactivatedAt), ne(users.id, authorId)))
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

async function issueContext(tx: Tx, issueId: string) {
  const issue = await tx.query.issues.findFirst({ where: eq(issues.id, issueId) });
  if (!issue) throw notFound("Issue");
  const project = await writableProject(tx, issue.projectId);
  return { ref: `${project.key}-${issue.number}`, title: issue.title };
}

export async function addComment(actor: Actor, issueId: string, rawBody: string) {
  requireActor(actor);
  const body = bodySchema.parse(rawBody);
  return db.transaction(async (tx) => {
    const issue = await issueContext(tx, issueId);
    const [comment] = await tx.insert(comments).values({ issueId, authorId: actor.id, body }).returning();
    await tx.update(issues).set({ updatedAt: new Date() }).where(eq(issues.id, issueId));
    return { comment, issue, notify: await syncMentions(tx, comment.id, actor.id, body) };
  });
}

/** Comments belong to their author. Not even an admin can change someone else's words. */
async function ownComment(tx: Tx, actor: Actor, commentId: string) {
  const comment = await tx.query.comments.findFirst({ where: eq(comments.id, commentId) });
  if (!comment) throw notFound("Comment");
  if (comment.authorId !== actor.id) throw forbidden("You can only change your own comments.");
  return comment;
}

export async function editComment(actor: Actor, commentId: string, rawBody: string) {
  requireActor(actor);
  const body = bodySchema.parse(rawBody);
  return db.transaction(async (tx) => {
    const comment = await ownComment(tx, actor, commentId);
    const issue = await issueContext(tx, comment.issueId);
    await tx.update(comments).set({ body, editedAt: new Date() }).where(eq(comments.id, commentId));
    return { comment, issue, notify: await syncMentions(tx, commentId, actor.id, body) };
  });
}

export async function deleteComment(actor: Actor, commentId: string) {
  requireActor(actor);
  await db.transaction(async (tx) => {
    const comment = await ownComment(tx, actor, commentId);
    await issueContext(tx, comment.issueId);
    await tx.delete(comments).where(eq(comments.id, commentId));
  });
}

// --------------------------------------------------------------- mentions

export async function countUnreadMentions(actor: Actor) {
  requireActor(actor);
  const [row] = await db
    .select({ total: count() })
    .from(mentions)
    .where(and(eq(mentions.userId, actor.id), isNull(mentions.readAt)));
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
    .where(eq(mentions.userId, actor.id))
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
