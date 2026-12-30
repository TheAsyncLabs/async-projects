import { eq } from "drizzle-orm";
import type { Role } from "@/lib/constants";
import type { DbOrTx } from "../db";
import { AppError, forbidden, notFound } from "../errors";
import { projects } from "../schema";

/**
 * The signed-in person, re-read from the database on every request.
 * Every service function takes one, so nothing can be read or written without it.
 *
 * The rules: every member can see and work in every project. Admins also manage
 * people, project settings and GitHub links.
 */
export type Actor = { id: string; role: Role };

export function requireActor(actor: Actor | null | undefined): asserts actor is Actor {
  if (!actor?.id) throw new AppError("Sign in to continue.", 401);
}

export function requireAdmin(actor: Actor | null | undefined): asserts actor is Actor {
  requireActor(actor);
  if (actor.role !== "admin") throw forbidden("Only an admin can do that.");
}

/** Loads a project that is about to change. Archived projects are read-only. */
export async function writableProject(tx: DbOrTx, projectId: string) {
  const project = await tx.query.projects.findFirst({ where: eq(projects.id, projectId) });
  if (!project) throw notFound("Project");
  if (project.archivedAt) throw forbidden("This project is archived. An admin can restore it.");
  return project;
}

