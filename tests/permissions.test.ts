import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { db } from "@/server/db";
import { comments as commentsTable, issues as issuesTable, users } from "@/server/schema";
import * as attachments from "@/server/services/attachments";
import * as comments from "@/server/services/comments";
import * as issues from "@/server/services/issues";
import * as people from "@/server/services/people";
import * as projects from "@/server/services/projects";
import * as repoLinks from "@/server/services/repo-links";
import { makeProject, makeUser, nobody } from "./helpers";

type User = Awaited<ReturnType<typeof makeUser>>;
let admin: User, author: User, other: User;
let project: Awaited<ReturnType<typeof makeProject>>;
let issue: Awaited<ReturnType<typeof issues.createIssue>>;

const file = (name = "note.txt", type = "text/plain") => new File(["hello"], name, { type });

beforeAll(async () => {
  admin = await makeUser("admin");
  author = await makeUser();
  other = await makeUser();
  project = await makeProject("WEB");
  issue = await issues.createIssue(author, project.id, { title: "Broken link", type: "bug" });
});

/** Calls every exported service function that takes an actor, so a new one cannot be forgotten. */
const NOT_ACTOR_FUNCTIONS = new Set(["normalizeEmail", "canSignIn", "pickAllowedEmail", "toHandle", "admitUser", "topPosition"]);

describe("without a signed-in member", () => {
  const modules = { attachments, comments, issues, people, projects, repoLinks };
  for (const [moduleName, module] of Object.entries(modules))
    for (const [name, fn] of Object.entries(module)) {
      if (NOT_ACTOR_FUNCTIONS.has(name)) continue;
      test(`${moduleName}.${name} refuses`, async () => {
        const call = fn as (...args: unknown[]) => Promise<unknown>;
        await expect(call(nobody, issue.id, {})).rejects.toThrow("Sign in to continue.");
      });
    }
});

describe("members", () => {
  test("cannot use admin functions", async () => {
    const attempts = [
      () => projects.createProject(other, { name: "X", key: "XX" }),
      () => projects.updateProject(other, project.id, { name: "X", description: "" }),
      () => projects.setArchived(other, project.id, true),
      () => projects.deleteLabel(other, "any"),
      () => people.listMembers(other),
      () => issues.getTeamStatus(other),
      () => issues.getPersonStatus(other, other.id),
      () => issues.getPersonStatus(other, null),
      () => people.listInvites(other),
      () => people.inviteMember(other, { email: "x@example.com", role: "admin" }),
      () => people.revokeInvite(other, "x@example.com"),
      () => people.changeRole(other, other.id, "admin"),
      () => people.removeMember(other, admin.id),
      () => repoLinks.listLinkableRepos(other),
      () => repoLinks.linkRepo(other, project.id, 1),
      () => repoLinks.unlinkRepo(other, project.id),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow("Only an admin");
  });

  test("can edit any issue but delete only their own", async () => {
    await issues.updateIssue(other, issue.id, { priority: "high" });
    expect((await issues.getIssue(other, "WEB-1")).priority).toBe("high");
    await expect(issues.deleteIssue(other, issue.id)).rejects.toThrow("Only the person who created");
    const mine = await issues.createIssue(other, project.id, { title: "Mine" });
    await issues.deleteIssue(other, mine.id);
    const theirs = await issues.createIssue(other, project.id, { title: "Admin may delete" });
    await issues.deleteIssue(admin, theirs.id);
  });

  test("cannot smuggle protected fields through an update", async () => {
    const input = { title: "New", number: 999, projectId: "other", creatorId: other.id } as issues.UpdateIssueInput;
    await issues.updateIssue(other, issue.id, input);
    const row = await db.query.issues.findFirst({ where: eq(issuesTable.id, issue.id) });
    expect(row).toMatchObject({ title: "New", number: 1, projectId: project.id, creatorId: author.id });
  });
});

describe("comments", () => {
  test("only the author can edit or delete, not even an admin", async () => {
    const { comment } = await comments.addComment(author, issue.id, "First");
    for (const person of [other, admin]) {
      await expect(comments.editComment(person, comment.id, "Changed")).rejects.toThrow("your own comments");
      await expect(comments.deleteComment(person, comment.id)).rejects.toThrow("your own comments");
    }
    await comments.editComment(author, comment.id, "Second");
    const row = await db.query.comments.findFirst({ where: eq(commentsTable.id, comment.id) });
    expect(row?.body).toBe("Second");
    expect(row?.editedAt).not.toBeNull();
    await comments.deleteComment(author, comment.id);
    expect(await db.query.comments.findFirst({ where: eq(commentsTable.id, comment.id) })).toBeUndefined();
  });

  test("mentions reach the right people once", async () => {
    const body = `Hi @${other.handle}, cc @${author.handle} @ghost and \`@${admin.handle}\``;
    const { comment, notify } = await comments.addComment(author, issue.id, body);
    expect(notify.map((person) => person.id)).toEqual([other.id]);
    expect(await comments.countUnreadMentions(other)).toBe(1);
    const edited = await comments.editComment(author, comment.id, `${body} and @${admin.handle}`);
    expect(edited.notify.map((person) => person.id)).toEqual([admin.id]);
    await comments.markMentionsRead(other);
    expect(await comments.countUnreadMentions(other)).toBe(0);
    expect(await comments.countUnreadMentions(admin)).toBe(1);
  });
});

describe("attachments", () => {
  test("open for members, deletable by uploader or admin only", async () => {
    const { id } = await attachments.addAttachment(author, issue.id, file("../../etc/passwd"));
    const opened = await attachments.openAttachment(other, id);
    expect(await new Response(opened.stream).text()).toBe("hello");
    expect(opened).toMatchObject({ filename: "passwd", inline: false });
    await expect(attachments.removeAttachment(other, id)).rejects.toThrow("Only the person who added");
    await attachments.removeAttachment(author, id);
    await expect(attachments.openAttachment(author, id)).rejects.toThrow("not found");
    const second = await attachments.addAttachment(author, issue.id, file());
    await attachments.removeAttachment(admin, second.id);
  });

  test("files that could run scripts never open inline", async () => {
    for (const type of ["text/html", "image/svg+xml", "application/pdf"]) {
      const { id } = await attachments.addAttachment(author, issue.id, file("x", type));
      expect((await attachments.openAttachment(author, id)).inline).toBe(false);
    }
  });

  test("rejects empty and oversized files", async () => {
    await expect(attachments.addAttachment(author, issue.id, new File([], "x"))).rejects.toThrow("empty");
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big");
    await expect(attachments.addAttachment(author, issue.id, big)).rejects.toThrow("4 MB");
  });
});

describe("project boundaries", () => {
  test("a label from another project is refused", async () => {
    const elsewhere = await makeProject("ELSE");
    const label = await projects.createLabel(author, elsewhere.id, { name: "UI", color: "#F06B3A" });
    await expect(issues.updateIssue(author, issue.id, { labelIds: [label.id] })).rejects.toThrow("not in this project");
  });

  test("an archived project is read-only", async () => {
    const old = await makeProject("OLD");
    const kept = await issues.createIssue(author, old.id, { title: "Kept" });
    await projects.setArchived(admin, old.id, true);
    expect((await issues.getIssue(author, "OLD-1")).title).toBe("Kept");
    const attempts = [
      () => issues.createIssue(author, old.id, { title: "No" }),
      () => issues.updateIssue(author, kept.id, { title: "No" }),
      () => issues.moveIssue(author, kept.id, { status: "done", beforeId: null }),
      () => issues.deleteIssue(author, kept.id),
      () => comments.addComment(author, kept.id, "No"),
      () => attachments.addAttachment(author, kept.id, file()),
      () => projects.createLabel(author, old.id, { name: "No", color: "#F06B3A" }),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow("archived");
  });
});

describe("admins", () => {
  test("cannot remove or demote the last admin", async () => {
    await expect(people.changeRole(admin, admin.id, "member")).rejects.toThrow("at least one admin");
    await expect(people.removeMember(admin, admin.id)).rejects.toThrow("at least one admin");
    const second = await makeUser("admin");
    const results = await Promise.allSettled([
      people.removeMember(admin, second.id),
      people.removeMember(second, admin.id),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const left = (await db.select().from(users)).filter((user) => user.role === "admin" && !user.deactivatedAt);
    expect(left).toHaveLength(1);
  });
});
