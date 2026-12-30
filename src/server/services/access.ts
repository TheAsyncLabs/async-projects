import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import type { Role } from "@/lib/constants";
import { db, type DbOrTx } from "../db";
import { AppError, forbidden, notFound } from "../errors";
import { projectMembers, projects, users } from "../schema";

/**
 * The signed-in person, re-read from the database on every request.
 * Every service function takes one, so nothing can be read or written without it.
 *
 * The rules: every member can see and work in every project, except private ones
 * they were not added to. Admins see everything, and also manage people, project
 * settings and GitHub links.
 */
export type Actor = { id: string; role: Role };

export function requireActor(actor: Actor | null | undefined): asserts actor is Actor {
  if (!actor?.id) throw new AppError("Sign in to continue.", 401);
}

export function requireAdmin(actor: Actor | null | undefined): asserts actor is Actor {
  requireActor(actor);
  if (actor.role !== "admin") throw forbidden("Only an admin can do that.");
}

/** Condition on `projects`: the ones this person may see. Every query that lists project data needs it. */
export function visibleTo(actor: Actor): SQL | undefined {
  if (actor.role === "admin") return undefined;
  const joined = db.select({ id: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, actor.id));
  return or(eq(projects.private, false), inArray(projects.id, joined));
}

/** The same rule from the other side. Condition on `users`: active people who may see this project. */
export function canSee(project: { id: string; private: boolean }): SQL | undefined {
  const active = isNull(users.deactivatedAt);
  if (!project.private) return active;
  const joined = db.select({ id: projectMembers.userId }).from(projectMembers).where(eq(projectMembers.projectId, project.id));
  return and(active, or(eq(users.role, "admin"), inArray(users.id, joined)));
}

/**
 * Loads a project this person may see. A hidden project looks exactly like a
 * missing one; `what` names the thing they asked for, so the message gives nothing away.
 */
export async function readableProject(tx: DbOrTx, actor: Actor, projectId: string, what = "Project") {
  const [project] = await tx
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), visibleTo(actor)));
  if (!project) throw notFound(what);
  return project;
}

/** Loads a project that is about to change. Archived projects are read-only. */
export async function writableProject(tx: DbOrTx, actor: Actor, projectId: string, what = "Project") {
  const project = await readableProject(tx, actor, projectId, what);
  if (project.archivedAt) throw forbidden("This project is archived. An admin can restore it.");
  return project;
}

