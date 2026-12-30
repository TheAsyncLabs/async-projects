import { count, eq } from "drizzle-orm";
import { MAX_ATTACHMENTS_PER_ISSUE, MAX_ATTACHMENT_BYTES } from "@/lib/constants";
import { db } from "../db";
import { AppError, forbidden, notFound } from "../errors";
import { attachments, issues } from "../schema";
import { deleteFile, readFile, saveFile } from "../storage";
import { type Actor, readableProject, requireActor, writableProject } from "./access";

/** Only these may open in the browser. Everything else downloads, so an uploaded page cannot run here. */
const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

function cleanFilename(name: string) {
  const base = name.split(/[/\\]/).pop() ?? "";
   
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(-150) || "file";
}

/** Finds the project behind an issue and checks this person may see it, or change it. */
async function checkIssue(check: typeof readableProject, actor: Actor, issueId: string, what: string) {
  const issue = await db.query.issues.findFirst({ where: eq(issues.id, issueId) });
  if (!issue) throw notFound(what);
  await check(db, actor, issue.projectId, what);
}

export async function addAttachment(actor: Actor, issueId: string, file: File) {
  requireActor(actor);
  await checkIssue(writableProject, actor, issueId, "Issue");
  if (file.size === 0) throw new AppError("That file is empty.");
  if (file.size > MAX_ATTACHMENT_BYTES) throw new AppError("Files can be up to 4 MB.", 413);
  const [{ total }] = await db.select({ total: count() }).from(attachments).where(eq(attachments.issueId, issueId));
  if (total >= MAX_ATTACHMENTS_PER_ISSUE)
    throw new AppError(`An issue can hold up to ${MAX_ATTACHMENTS_PER_ISSUE} files.`, 409);

  const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type.toLowerCase() : "application/octet-stream";
  const storageKey = `attachments/${crypto.randomUUID()}`;
  await saveFile(storageKey, new Uint8Array(await file.arrayBuffer()), contentType);
  try {
    const [row] = await db
      .insert(attachments)
      .values({
        issueId,
        uploaderId: actor.id,
        filename: cleanFilename(file.name),
        contentType,
        size: file.size,
        storageKey,
      })
      .returning({ id: attachments.id, filename: attachments.filename, contentType: attachments.contentType });
    return row;
  } catch (error) {
    await deleteFile(storageKey);
    throw error;
  }
}

export async function openAttachment(actor: Actor, attachmentId: string) {
  requireActor(actor);
  const row = await db.query.attachments.findFirst({ where: eq(attachments.id, attachmentId) });
  if (!row) throw notFound("File");
  await checkIssue(readableProject, actor, row.issueId, "File");
  const stream = await readFile(row.storageKey);
  if (!stream) throw notFound("File");
  return { stream, filename: row.filename, contentType: row.contentType, size: row.size, inline: INLINE_TYPES.has(row.contentType) };
}

export async function removeAttachment(actor: Actor, attachmentId: string) {
  requireActor(actor);
  const row = await db.query.attachments.findFirst({ where: eq(attachments.id, attachmentId) });
  if (!row) throw notFound("File");
  await checkIssue(writableProject, actor, row.issueId, "File");
  if (row.uploaderId !== actor.id && actor.role !== "admin")
    throw forbidden("Only the person who added a file, or an admin, can delete it.");
  await db.delete(attachments).where(eq(attachments.id, attachmentId));
  await deleteFile(row.storageKey);
}
