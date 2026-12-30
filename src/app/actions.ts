"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { Role, Status } from "@/lib/constants";
import { signOut } from "@/server/auth";
import { appUrl, isEmailEnabled } from "@/server/env";
import { AppError } from "@/server/errors";
import { publicMessage } from "@/server/http";
import { sendMail } from "@/server/mail";
import type { Actor } from "@/server/services/access";
import * as attachments from "@/server/services/attachments";
import * as comments from "@/server/services/comments";
import * as issues from "@/server/services/issues";
import * as people from "@/server/services/people";
import * as projects from "@/server/services/projects";
import * as repoLinks from "@/server/services/repo-links";
import { currentUser } from "@/server/session";

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Every action goes through here: it finds out who is asking from the session
 * (never from the arguments), then the service function checks what they may do.
 */
async function act<T>(run: (actor: Actor & { name: string }) => Promise<T>): Promise<Result<T>> {
  try {
    const user = await currentUser();
    if (!user) throw new AppError("Your session has ended. Sign in again.", 401);
    const data = await run(user);
    refresh();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: publicMessage(error).message };
  }
}

const field = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

function mailLater(mail: Parameters<typeof sendMail>[0]) {
  after(() => sendMail(mail).catch((error) => console.error("Could not send an email:", error)));
}

export async function signOutAction() {
  await signOut({ redirectTo: "/sign-in" });
}

// ---------------------------------------------------------------- issues

export async function createIssueAction(projectId: string, input: issues.CreateIssueInput) {
  return act(async (actor) => {
    const issue = await issues.createIssue(actor, projectId, input);
    return { id: issue.id, ref: issue.ref };
  });
}

export async function updateIssueAction(issueId: string, input: issues.UpdateIssueInput) {
  return act(async (actor) => void (await issues.updateIssue(actor, issueId, input)));
}

export async function setParentAction(issueId: string, parentRef: string | null) {
  return act((actor) => issues.setParent(actor, issueId, parentRef));
}

export async function moveIssueAction(issueId: string, input: { status: Status; beforeId: string | null }) {
  return act(async (actor) => void (await issues.moveIssue(actor, issueId, input)));
}

export async function deleteIssueAction(issueId: string): Promise<Result> {
  const result = await act((actor) => issues.deleteIssue(actor, issueId));
  if (!result.ok) return result;
  redirect(`/p/${result.data}`);
}

export async function deleteAttachmentAction(attachmentId: string) {
  return act(async (actor) => void (await attachments.removeAttachment(actor, attachmentId)));
}

// -------------------------------------------------------------- comments

function notifyMentioned(
  actorName: string,
  { comment, issue, notify }: Awaited<ReturnType<typeof comments.addComment>>,
) {
  for (const person of notify)
    mailLater({
      to: person.email,
      subject: `${actorName} mentioned you in ${issue.ref}`,
      lines: [`${actorName} mentioned you in a comment on ${issue.ref}: ${issue.title}`],
      action: { label: "Read the comment", url: `${appUrl()}/issues/${issue.ref}#comment-${comment.id}` },
    });
}

export async function addCommentAction(issueId: string, body: string) {
  return act(async (actor) => notifyMentioned(actor.name, await comments.addComment(actor, issueId, body)));
}

export async function editCommentAction(commentId: string, body: string) {
  return act(async (actor) => notifyMentioned(actor.name, await comments.editComment(actor, commentId, body)));
}

export async function deleteCommentAction(commentId: string) {
  return act(async (actor) => void (await comments.deleteComment(actor, commentId)));
}

export async function markMentionsReadAction() {
  return act((actor) => comments.markMentionsRead(actor));
}

// -------------------------------------------------------------- projects

export async function createProjectAction(_: unknown, form: FormData): Promise<Result<undefined>> {
  const result = await act((actor) =>
    projects.createProject(actor, {
      name: field(form, "name"),
      key: field(form, "key"),
      description: field(form, "description"),
      private: form.has("private"),
    }),
  );
  if (!result.ok) return result;
  // A private project starts with admins only, so go straight to choosing people.
  redirect(result.data.private ? `/p/${result.data.key}/settings` : `/p/${result.data.key}`);
}

export async function setProjectAccessAction(projectId: string, input: { private: boolean; memberIds: string[] }) {
  return act((actor) => projects.setProjectAccess(actor, projectId, input));
}

export async function updateProjectAction(projectId: string, _: unknown, form: FormData) {
  return act((actor) =>
    projects.updateProject(actor, projectId, { name: field(form, "name"), description: field(form, "description") }),
  );
}

export async function setArchivedAction(projectId: string, archived: boolean) {
  return act((actor) => projects.setArchived(actor, projectId, archived));
}

export async function createLabelAction(projectId: string, input: { name: string; color: string }) {
  return act(async (actor) => {
    const { id, name, color } = await projects.createLabel(actor, projectId, input);
    return { id, name, color };
  });
}

export async function deleteLabelAction(labelId: string) {
  return act((actor) => projects.deleteLabel(actor, labelId));
}

export async function linkRepoAction(projectId: string, _: unknown, form: FormData) {
  return act((actor) => repoLinks.linkRepo(actor, projectId, Number(field(form, "repoId"))));
}

export async function unlinkRepoAction(projectId: string) {
  return act((actor) => repoLinks.unlinkRepo(actor, projectId));
}

// ---------------------------------------------------------------- people

export async function inviteAction(_: unknown, form: FormData) {
  return act(async (actor) => {
    const invite = await people.inviteMember(actor, { email: field(form, "email"), role: field(form, "role") as Role });
    const signInUrl = `${appUrl()}/sign-in`;
    const emailed = isEmailEnabled();
    if (emailed)
      mailLater({
        to: invite.email,
        subject: "You're invited to Async Projects",
        lines: [`${actor.name} invited you to Async Projects.`, `Sign in with ${invite.email}. The invite lasts 14 days.`],
        action: { label: "Accept the invite", url: signInUrl },
      });
    return { email: invite.email, emailed, signInUrl };
  });
}

export async function revokeInviteAction(email: string) {
  return act((actor) => people.revokeInvite(actor, email));
}

export async function changeRoleAction(userId: string, role: Role) {
  return act((actor) => people.changeRole(actor, userId, role));
}

export async function removeMemberAction(userId: string) {
  return act((actor) => people.removeMember(actor, userId));
}

export async function updateProfileAction(_: unknown, form: FormData) {
  return act((actor) => people.updateProfile(actor, { name: field(form, "name"), handle: field(form, "handle") }));
}
