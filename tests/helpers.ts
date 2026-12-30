import { db } from "@/server/db";
import { projects, repoLinks, users } from "@/server/schema";
import type { Actor } from "@/server/services/access";

let next = 0;

export async function makeUser(role: "admin" | "member" = "member", overrides: Partial<typeof users.$inferInsert> = {}) {
  const n = ++next;
  const [user] = await db
    .insert(users)
    .values({ email: `person${n}@example.com`, name: `Person ${n}`, handle: `person-${n}`, role, ...overrides })
    .returning();
  return user;
}

export async function makeProject(key: string) {
  const [project] = await db.insert(projects).values({ key, name: `Project ${key}` }).returning();
  return project;
}

export async function makeRepoLink(projectId: string, repoId: number, installationId = 1) {
  await db.insert(repoLinks).values({ projectId, repoId, installationId, repoFullName: `example/repo-${repoId}` });
}

export const nobody = null as unknown as Actor;
