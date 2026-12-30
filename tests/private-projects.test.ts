import { beforeAll, describe, expect, test } from "vitest";
import type { Actor } from "@/server/services/access";
import * as attachments from "@/server/services/attachments";
import * as comments from "@/server/services/comments";
import * as issues from "@/server/services/issues";
import * as people from "@/server/services/people";
import * as projects from "@/server/services/projects";
import * as repoLinks from "@/server/services/repo-links";
import { makeUser } from "./helpers";

type User = Awaited<ReturnType<typeof makeUser>>;
let admin: User, insider: User, outsider: User;
let project: Awaited<ReturnType<typeof projects.createProject>>;
let issue: Awaited<ReturnType<typeof issues.createIssue>>;
let commentId: string, fileId: string;

const file = () => new File(["secret"], "plan.txt", { type: "text/plain" });
const keys = async (actor: Actor) => (await projects.listProjects(actor, { archived: true })).map((row) => row.key);
const share = (memberIds: string[], isPrivate = true) =>
  projects.setProjectAccess(admin, project.id, { private: isPrivate, memberIds });

beforeAll(async () => {
  admin = await makeUser("admin");
  insider = await makeUser();
  outsider = await makeUser();
  project = await projects.createProject(admin, { name: "Quiet", key: "QT", private: true });
  await share([insider.id]);
  issue = await issues.createIssue(insider, project.id, { title: "Hidden" });
  commentId = (await comments.addComment(insider, issue.id, "Between us")).comment.id;
  fileId = (await attachments.addAttachment(insider, issue.id, file())).id;
});

/** Every way to reach a project's data with an ID or key in hand. */
const doors: Record<string, (actor: Actor) => Promise<unknown>> = {
  "projects.getProject": (a) => projects.getProject(a, "QT"),
  "projects.listLabels": (a) => projects.listLabels(a, project.id),
  "projects.createLabel": (a) => projects.createLabel(a, project.id, { name: `L${a.id.slice(0, 8)}`, color: "#F06B3A" }),
  "people.listProjectPeople": (a) => people.listProjectPeople(a, project.id),
  "repoLinks.getRepoLink": (a) => repoLinks.getRepoLink(a, project.id),
  "issues.getBoard": (a) => issues.getBoard(a, project.id),
  "issues.listIssues": (a) => issues.listIssues(a, project.id),
  "issues.getIssue": (a) => issues.getIssue(a, "QT-1"),
  "issues.createIssue": (a) => issues.createIssue(a, project.id, { title: "New" }),
  "issues.updateIssue": (a) => issues.updateIssue(a, issue.id, { priority: "high" }),
  "issues.setParent": (a) => issues.setParent(a, issue.id, null),
  "issues.moveIssue": (a) => issues.moveIssue(a, issue.id, { status: "todo", beforeId: null }),
  "issues.deleteIssue": async (a) => issues.deleteIssue(a, a.id === outsider.id ? issue.id : (await issues.createIssue(a, project.id, { title: "x" })).id),
  "comments.addComment": (a) => comments.addComment(a, issue.id, "Hello"),
  "comments.editComment": async (a) => comments.editComment(a, a.id === outsider.id ? commentId : (await comments.addComment(a, issue.id, "x")).comment.id, "y"),
  "comments.deleteComment": async (a) => comments.deleteComment(a, a.id === outsider.id ? commentId : (await comments.addComment(a, issue.id, "x")).comment.id),
  "attachments.addAttachment": (a) => attachments.addAttachment(a, issue.id, file()),
  "attachments.openAttachment": (a) => attachments.openAttachment(a, fileId),
  "attachments.removeAttachment": async (a) => attachments.removeAttachment(a, a.id === outsider.id ? fileId : (await attachments.addAttachment(a, issue.id, file())).id),
};

/** Reviewed by hand: admin-only, about the person themselves, or listing only what is visible (tested below). */
const NO_DOOR = new Set([
  "projects.listProjects", "projects.createProject", "projects.updateProject", "projects.setArchived", "projects.deleteLabel",
  "projects.getProjectAccess", "projects.setProjectAccess", "issues.listAssignedToMe", "issues.getTeamStatus", "issues.getPersonStatus", "issues.topPosition",
  "comments.countUnreadMentions", "comments.listMentions", "comments.markMentionsRead",
  "repoLinks.listLinkableRepos", "repoLinks.linkRepo", "repoLinks.unlinkRepo",
  "people.normalizeEmail", "people.canSignIn", "people.pickAllowedEmail", "people.toHandle", "people.admitUser",
  "people.listMembers", "people.listInvites", "people.inviteMember", "people.revokeInvite", "people.changeRole",
  "people.removeMember", "people.updateProfile",
]);

test("every service function has been considered here", () => {
  const modules = { attachments, comments, issues, people, projects, repoLinks };
  const all = Object.entries(modules).flatMap(([name, module]) =>
    Object.entries(module).filter(([, value]) => typeof value === "function").map(([fn]) => `${name}.${fn}`),
  );
  expect(all.filter((name) => !doors[name] && !NO_DOOR.has(name))).toEqual([]);
});

describe("a private project", () => {
  for (const [name, open] of Object.entries(doors))
    test(`${name}: hidden from outsiders, open to insiders and admins`, async () => {
      // "Not found", never "not allowed", so nobody can tell that it exists.
      await expect(open(outsider)).rejects.toMatchObject({ status: 404 });
      await expect(open(insider)).resolves.not.toThrow();
      await expect(open(admin)).resolves.not.toThrow();
    });

  test("a hidden issue answers exactly like a missing one", async () => {
    const message = (call: Promise<unknown>) => call.then(() => "opened", (error: Error) => error.message);
    expect(await message(issues.updateIssue(outsider, issue.id, {}))).toBe(await message(issues.updateIssue(outsider, "none", {})));
    expect(await message(comments.deleteComment(outsider, commentId))).toBe(await message(comments.deleteComment(outsider, "none")));
    expect(await message(attachments.openAttachment(outsider, fileId))).toBe(await message(attachments.openAttachment(outsider, "none")));
  });

  test("is only listed for people with access", async () => {
    expect(await keys(outsider)).not.toContain("QT");
    expect(await keys(insider)).toContain("QT");
    expect(await keys(admin)).toContain("QT");
  });

  test("only offers people who can see it, and refuses the rest", async () => {
    const ids = (await people.listProjectPeople(insider, project.id)).map((person) => person.id);
    expect(ids).toEqual(expect.arrayContaining([admin.id, insider.id]));
    expect(ids).not.toContain(outsider.id);
    await expect(issues.updateIssue(insider, issue.id, { assigneeId: outsider.id })).rejects.toThrow("does not have access");
    await expect(issues.createIssue(insider, project.id, { title: "x", assigneeId: outsider.id })).rejects.toThrow("does not have access");
  });

  test("does not notify people who cannot see it", async () => {
    const { notify } = await comments.addComment(insider, issue.id, `@${outsider.handle} @${admin.handle}`);
    expect(notify.map((person) => person.id)).toEqual([admin.id]);
    expect(await comments.countUnreadMentions(outsider)).toBe(0);
  });

  test("only admins can change who sees it", async () => {
    await expect(projects.setProjectAccess(insider, project.id, { private: false, memberIds: [] })).rejects.toThrow("Only an admin");
    await expect(projects.getProjectAccess(insider, project.id)).rejects.toThrow("Only an admin");
  });
});

describe("when access changes", () => {
  test("losing access hides old mentions and assignments at once", async () => {
    const guest = await makeUser();
    await share([insider.id, guest.id]);
    await issues.updateIssue(insider, issue.id, { assigneeId: guest.id });
    await comments.addComment(insider, issue.id, `@${guest.handle}`);
    expect(await comments.countUnreadMentions(guest)).toBe(1);
    expect(await comments.listMentions(guest)).toHaveLength(1);
    expect(await issues.listAssignedToMe(guest)).toHaveLength(1);

    await share([insider.id]);
    expect(await comments.countUnreadMentions(guest)).toBe(0);
    expect(await comments.listMentions(guest)).toHaveLength(0);
    expect(await issues.listAssignedToMe(guest)).toHaveLength(0);
    await expect(issues.getIssue(guest, "QT-1")).rejects.toThrow("not found");
  });

  test("an admin who becomes a member keeps only what they were added to", async () => {
    const former = await makeUser("admin");
    expect(await keys(former)).toContain("QT");
    await people.changeRole(admin, former.id, "member");
    expect(await keys({ id: former.id, role: "member" })).not.toContain("QT");
  });

  test("someone removed and invited back starts without private projects", async () => {
    const returning = await makeUser();
    await share([insider.id, returning.id]);
    await people.removeMember(admin, returning.id);
    await people.inviteMember(admin, { email: returning.email, role: "member" });
    expect(await keys(returning)).not.toContain("QT");
  });

  test("opening it to everyone forgets the old list", async () => {
    await share([insider.id], false);
    expect(await keys(outsider)).toContain("QT");
    await share([]);
    expect(await keys(insider)).not.toContain("QT");
  });
});
