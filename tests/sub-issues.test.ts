import { beforeAll, expect, test } from "vitest";
import { createIssue, deleteIssue, getBoard, getIssue, setParent, updateIssue } from "@/server/services/issues";
import { setArchived } from "@/server/services/projects";
import { makeProject, makeUser } from "./helpers";

let user: Awaited<ReturnType<typeof makeUser>>;
beforeAll(async () => {
  user = await makeUser();
});

test("a parent shows its sub-issues and how many are done", async () => {
  const project = await makeProject("SUB");
  const parent = await createIssue(user, project.id, { title: "Launch" });
  const one = await createIssue(user, project.id, { title: "One", parentId: parent.id });
  await createIssue(user, project.id, { title: "Two", parentId: parent.id });
  await updateIssue(user, one.id, { status: "done" });

  const page = await getIssue(user, parent.ref);
  expect(page.subIssues.map((child) => [child.ref, child.status])).toEqual([["SUB-2", "done"], ["SUB-3", "todo"]]);
  expect((await getIssue(user, one.ref)).parent).toEqual({ ref: "SUB-1", title: "Launch" });
  const cards = new Map((await getBoard(user, project.id)).issues.map((card) => [card.ref, card]));
  expect(cards.get("SUB-1")).toMatchObject({ parentRef: null, subIssues: 2, subIssuesDone: 1 });
  expect(cards.get("SUB-2")).toMatchObject({ parentRef: "SUB-1", subIssues: 0, subIssuesDone: 0 });
});

test("a parent can be set by reference or number, and cleared", async () => {
  const project = await makeProject("SET");
  const [a, b] = [await createIssue(user, project.id, { title: "a" }), await createIssue(user, project.id, { title: "b" })];
  await setParent(user, b.id, "set-1");
  expect((await getIssue(user, b.ref)).parent?.ref).toBe(a.ref);
  await setParent(user, b.id, null);
  expect((await getIssue(user, b.ref)).parent).toBeNull();
  await setParent(user, b.id, " 1 ");
  expect((await getIssue(user, b.ref)).parent?.ref).toBe(a.ref);
  await expect(setParent(user, b.id, "nonsense")).rejects.toThrow("Enter an issue like SET-12");
  await expect(setParent(user, b.id, "SET-99")).rejects.toThrow("SET-99 not found");
});

test("loops are refused, even when two people close one from both ends", async () => {
  const project = await makeProject("LOOP");
  const made = [];
  for (const title of ["a", "b", "c"]) made.push(await createIssue(user, project.id, { title }));
  const [a, b, c] = made;
  await expect(setParent(user, a.id, "LOOP-1")).rejects.toThrow("its own parent");
  await setParent(user, b.id, a.ref);
  await setParent(user, c.id, b.ref);
  await expect(setParent(user, a.id, c.ref)).rejects.toThrow("already below");
  await setParent(user, b.id, null);
  const both = await Promise.allSettled([setParent(user, a.id, b.ref), setParent(user, b.id, a.ref)]);
  expect(both.filter((result) => result.status === "fulfilled")).toHaveLength(1);
});

test("a parent has to be in the same project", async () => {
  const [here, there] = [await makeProject("HERE"), await makeProject("THERE")];
  const child = await createIssue(user, here.id, { title: "child" });
  const foreign = await createIssue(user, there.id, { title: "foreign" });
  await expect(setParent(user, child.id, foreign.ref)).rejects.toThrow("has to be in this project");
  await expect(createIssue(user, here.id, { title: "x", parentId: foreign.id })).rejects.toThrow("Parent issue not found");
});

test("deleting a parent keeps its sub-issues, and archived projects stay read-only", async () => {
  const project = await makeProject("KEEP");
  const parent = await createIssue(user, project.id, { title: "parent" });
  const child = await createIssue(user, project.id, { title: "child", parentId: parent.id });
  await deleteIssue(user, parent.id);
  expect((await getIssue(user, child.ref)).parent).toBeNull();
  await setArchived(await makeUser("admin"), project.id, true);
  await expect(setParent(user, child.id, null)).rejects.toThrow("archived");
});
