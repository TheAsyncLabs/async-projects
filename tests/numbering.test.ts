import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { db } from "@/server/db";
import { issues } from "@/server/schema";
import { createIssue, deleteIssue, getIssue } from "@/server/services/issues";
import { makeProject, makeUser } from "./helpers";

test("issues created at the same moment get unique numbers with no gaps", async () => {
  const user = await makeUser();
  const [web, app] = [await makeProject("WEB"), await makeProject("APP")];
  await Promise.all(
    Array.from({ length: 60 }, (_, i) => createIssue(user, i % 2 ? web.id : app.id, { title: `Issue ${i}` })),
  );
  for (const project of [web, app]) {
    const rows = await db.select({ number: issues.number }).from(issues).where(eq(issues.projectId, project.id));
    expect(rows.map((row) => row.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  }
});

test("a failed create leaves no gap, and a deleted number is never reused", async () => {
  const user = await makeUser();
  const project = await makeProject("NUM");
  const first = await createIssue(user, project.id, { title: "One" });
  await expect(createIssue(user, project.id, { title: "Bad", assigneeId: "nobody" })).rejects.toThrow("does not have access");
  const second = await createIssue(user, project.id, { title: "Two" });
  expect([first.ref, second.ref]).toEqual(["NUM-1", "NUM-2"]);
  await deleteIssue(user, second.id);
  expect((await createIssue(user, project.id, { title: "Three" })).ref).toBe("NUM-3");
});

test("refs resolve in any case and reject nonsense", async () => {
  const user = await makeUser();
  const project = await makeProject("REF");
  await createIssue(user, project.id, { title: "Here" });
  expect((await getIssue(user, "ref-1")).title).toBe("Here");
  for (const ref of ["REF-2", "REF-0", "REF", "NOPE-1", "REF-1; drop"])
    await expect(getIssue(user, ref)).rejects.toThrow("not found");
});
