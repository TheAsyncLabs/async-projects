import { expect, test } from "vitest";
import { createIssue, getBoard, listIssues, moveIssue, updateIssue } from "@/server/services/issues";
import { createLabel } from "@/server/services/projects";
import { makeProject, makeUser } from "./helpers";

test("dragging keeps the order people see, even after many moves into one gap", async () => {
  const user = await makeUser();
  const project = await makeProject("BRD");
  const made = [];
  for (const title of ["a", "b", "c"]) made.push(await createIssue(user, project.id, { title }));
  const [a, b, c] = made;
  const column = async (status: string) =>
    (await getBoard(user, project.id)).issues.filter((issue) => issue.status === status).map((issue) => issue.title);

  expect(await column("todo")).toEqual(["c", "b", "a"]);
  await moveIssue(user, a.id, { status: "todo", beforeId: b.id });
  expect(await column("todo")).toEqual(["c", "a", "b"]);
  await moveIssue(user, c.id, { status: "in_review", beforeId: null });
  await moveIssue(user, a.id, { status: "in_review", beforeId: c.id });
  expect(await column("in_review")).toEqual(["a", "c"]);
  // Swapping the lower two over and over halves the gap each time until it has to be respaced.
  await moveIssue(user, b.id, { status: "in_review", beforeId: c.id });
  for (let i = 0; i < 40; i++) {
    await moveIssue(user, c.id, { status: "in_review", beforeId: b.id });
    expect(await column("in_review")).toEqual(["a", "c", "b"]);
    await moveIssue(user, b.id, { status: "in_review", beforeId: c.id });
    expect(await column("in_review")).toEqual(["a", "b", "c"]);
  }
});

test("the list searches and filters", async () => {
  const [user, other] = [await makeUser(), await makeUser()];
  const project = await makeProject("LST");
  const label = await createLabel(user, project.id, { name: "UI", color: "#F06B3A" });
  const bug = await createIssue(user, project.id, { title: "Button is 100% broken", type: "bug", assigneeId: user.id });
  await createIssue(user, project.id, { title: "Write docs", description: "about the button", labelIds: [label.id] });
  await createIssue(user, project.id, { title: "Shipped", status: "done", assigneeId: other.id });
  const titles = async (filters: Parameters<typeof listIssues>[2]) =>
    (await listIssues(user, project.id, filters)).issues.map((issue) => issue.title).sort();

  expect(await titles({ q: "button" })).toEqual(["Button is 100% broken", "Write docs"]);
  expect(await titles({ q: "100%" })).toEqual(["Button is 100% broken"]);
  expect(await titles({ q: "%" })).toEqual(["Button is 100% broken"]);
  expect(await titles({ q: bug.ref })).toEqual(["Button is 100% broken"]);
  expect(await titles({ status: "open" })).toEqual(["Button is 100% broken", "Write docs"]);
  expect(await titles({ assignee: "me" })).toEqual(["Button is 100% broken"]);
  expect(await titles({ assignee: "none" })).toEqual(["Write docs"]);
  expect(await titles({ label: label.id })).toEqual(["Write docs"]);
  expect(await titles({ type: "bug", status: "done" })).toEqual([]);
  expect(await titles({ status: "nonsense" })).toHaveLength(3);
  await updateIssue(user, bug.id, { status: "done" });
  expect(await titles({ status: "done" })).toEqual(["Button is 100% broken", "Shipped"]);
});
