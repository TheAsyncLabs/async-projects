import { eq } from "drizzle-orm";
import { db } from "../db";
import { AppError, notFound } from "../errors";
import { listInstalledRepos, type Repo } from "../github/app";
import { repoLinks } from "../schema";
import { type Actor, readableProject, requireActor, requireAdmin, writableProject } from "./access";

export async function getRepoLink(actor: Actor, projectId: string) {
  requireActor(actor);
  await readableProject(db, actor, projectId);
  return (await db.query.repoLinks.findFirst({ where: eq(repoLinks.projectId, projectId) })) ?? null;
}

export async function listLinkableRepos(actor: Actor): Promise<Repo[]> {
  requireAdmin(actor);
  return listInstalledRepos();
}

export async function linkRepo(
  actor: Actor,
  projectId: string,
  repoId: number,
  loadRepos: () => Promise<Repo[]> = listInstalledRepos,
) {
  requireAdmin(actor);
  await writableProject(db, actor, projectId);
  // The browser only sends an ID. Name and installation come from GitHub itself.
  const repo = (await loadRepos()).find((candidate) => candidate.id === repoId);
  if (!repo) throw new AppError("The GitHub App is not installed on that repository.", 404);
  const values = { installationId: repo.installationId, repoId: repo.id, repoFullName: repo.fullName, linkedById: actor.id };
  await db
    .insert(repoLinks)
    .values({ projectId, ...values })
    .onConflictDoUpdate({ target: repoLinks.projectId, set: values });
}

export async function unlinkRepo(actor: Actor, projectId: string) {
  requireAdmin(actor);
  const removed = await db.delete(repoLinks).where(eq(repoLinks.projectId, projectId)).returning();
  if (!removed.length) throw notFound("GitHub link");
}
