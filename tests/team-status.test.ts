import { expect, test } from "vitest";
import { createIssue, getPersonStatus, getTeamStatus, updateIssue } from "@/server/services/issues";
import { removeMember } from "@/server/services/people";
import { createProject, setArchived } from "@/server/services/projects";
import { makeProject, makeUser } from "./helpers";

test("counts each person's issues by status, private projects included", async () => {
  const [admin, busy, idle, gone, done] = [await makeUser("admin"), await makeUser(), await makeUser(), await makeUser(), await makeUser()];
  const [open, archived] = [await makeProject("TSA"), await makeProject("TSB")];
  const hidden = await createProject(admin, { name: "Hidden", key: "TSC", private: true });
  const add = (projectId: string, title: string, assigneeId: string | null, status: "todo" | "in_progress" | "done") =>
    createIssue(admin, projectId, { title, assigneeId, status });

  await add(open.id, "a", busy.id, "todo");
  await add(open.id, "b", busy.id, "in_progress");
  await add(open.id, "c", busy.id, "done");
  await add(open.id, "d", gone.id, "todo");
  await add(open.id, "e", done.id, "done");
  await add(open.id, "f", null, "todo");
  await add(hidden.id, "g", admin.id, "in_progress");
  await add(archived.id, "old open", busy.id, "todo");
  await add(archived.id, "old solved", busy.id, "done");
  await setArchived(admin, archived.id, true);
  await removeMember(admin, gone.id);
  await removeMember(admin, done.id);

  const { people, unassigned } = await getTeamStatus(admin);
  const row = (id: string) => people.find(({ person }) => person.id === id);
  // The open issue in the archived project does not count; the solved one does.
  expect(row(busy.id)).toMatchObject({ open: 2, counts: { todo: 1, in_progress: 1, in_review: 0, done: 2 } });
  expect(row(admin.id)?.counts.in_progress).toBe(1);
  expect(row(idle.id)).toMatchObject({ open: 0, left: false });
  expect(row(gone.id)).toMatchObject({ open: 1, left: true });
  expect(row(done.id)).toBeUndefined();
  expect(unassigned.counts.todo).toBe(1);

  const titles = async (id: string | null) =>
    Object.fromEntries((await getPersonStatus(admin, id)).columns.map((column) => [column.status, column.issues.map((issue) => issue.title).sort()]));
  expect(await titles(busy.id)).toEqual({ todo: ["a"], in_progress: ["b"], in_review: [], done: ["c", "old solved"] });
  expect((await titles(null)).todo).toEqual(["f"]);
  await expect(getPersonStatus(admin, "nobody")).rejects.toThrow("not found");

  const [first] = (await getPersonStatus(admin, busy.id)).columns[0].issues;
  await updateIssue(admin, first.id, { status: "done" });
  expect((await getTeamStatus(admin)).people.find(({ person }) => person.id === busy.id)).toMatchObject({ open: 1, counts: { done: 3 } });
});
