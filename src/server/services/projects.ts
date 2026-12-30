import { and, asc, count, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { LABEL_COLORS } from "@/lib/constants";
import { db } from "../db";
import { AppError, notFound } from "../errors";
import { issueLabels, issues, labels, projectMembers, projects, users } from "../schema";
import { type Actor, readableProject, requireActor, requireAdmin, visibleTo, writableProject } from "./access";

const name = z.string().trim().min(1, "Enter a name.").max(80);
const description = z.string().trim().max(500);
const createSchema = z.object({
  name,
  key: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9]{1,5}$/, "Use 2 to 6 letters or numbers, starting with a letter."),
  description: description.default(""),
  private: z.boolean().default(false),
});

export async function listProjects(actor: Actor, options: { archived?: boolean } = {}) {
  requireActor(actor);
  return db
    .select({
      id: projects.id,
      key: projects.key,
      name: projects.name,
      description: projects.description,
      private: projects.private,
      archivedAt: projects.archivedAt,
      openIssues: count(issues.id),
    })
    .from(projects)
    .leftJoin(issues, and(eq(issues.projectId, projects.id), ne(issues.status, "done")))
    .where(and(visibleTo(actor), options.archived ? undefined : isNull(projects.archivedAt)))
    .groupBy(projects.id)
    .orderBy(asc(projects.name));
}

export async function getProject(actor: Actor, key: string) {
  requireActor(actor);
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.key, key.toUpperCase()), visibleTo(actor)));
  if (!project) throw notFound("Project");
  return project;
}

export async function createProject(actor: Actor, input: z.input<typeof createSchema>) {
  requireAdmin(actor);
  const values = createSchema.parse(input);
  const [project] = await db.insert(projects).values(values).onConflictDoNothing({ target: projects.key }).returning();
  if (!project) throw new AppError(`The key ${values.key} is already used by another project.`, 409);
  return project;
}

export async function updateProject(actor: Actor, projectId: string, input: { name: string; description: string }) {
  requireAdmin(actor);
  const values = z.object({ name, description }).parse(input);
  const updated = await db.update(projects).set(values).where(eq(projects.id, projectId)).returning({ id: projects.id });
  if (!updated.length) throw notFound("Project");
}

export async function setArchived(actor: Actor, projectId: string, archived: boolean) {
  requireAdmin(actor);
  const updated = await db
    .update(projects)
    .set({ archivedAt: archived ? new Date() : null })
    .where(eq(projects.id, projectId))
    .returning({ id: projects.id });
  if (!updated.length) throw notFound("Project");
}

/** Everyone who could be given access. Admins are left out: they always have it. */
export async function getProjectAccess(actor: Actor, projectId: string) {
  requireAdmin(actor);
  const people = await db
    .select({ id: users.id, name: users.name, handle: users.handle, image: users.image, joined: projectMembers.userId })
    .from(users)
    .leftJoin(projectMembers, and(eq(projectMembers.userId, users.id), eq(projectMembers.projectId, projectId)))
    .where(and(isNull(users.deactivatedAt), eq(users.role, "member")))
    .orderBy(asc(users.name));
  return people.map(({ joined, ...person }) => ({ ...person, hasAccess: joined !== null }));
}

/** Replaces who can see a project. Takes effect on everyone's next request. */
export async function setProjectAccess(actor: Actor, projectId: string, input: { private: boolean; memberIds: string[] }) {
  requireAdmin(actor);
  const values = z.object({ private: z.boolean(), memberIds: z.array(z.string().max(64)).max(1000) }).parse(input);
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(projects)
      .set({ private: values.private })
      .where(eq(projects.id, projectId))
      .returning({ id: projects.id });
    if (!updated.length) throw notFound("Project");
    await tx.delete(projectMembers).where(eq(projectMembers.projectId, projectId));
    if (!values.private || !values.memberIds.length) return;
    const people = await tx
      .select({ userId: users.id })
      .from(users)
      .where(and(inArray(users.id, values.memberIds), isNull(users.deactivatedAt)));
    if (people.length) await tx.insert(projectMembers).values(people.map(({ userId }) => ({ projectId, userId })));
  });
}

// ---------------------------------------------------------------- labels

export async function listLabels(actor: Actor, projectId: string) {
  requireActor(actor);
  await readableProject(db, actor, projectId);
  return db
    .select({ id: labels.id, name: labels.name, color: labels.color, uses: count(issueLabels.issueId) })
    .from(labels)
    .leftJoin(issueLabels, eq(issueLabels.labelId, labels.id))
    .where(eq(labels.projectId, projectId))
    .groupBy(labels.id)
    .orderBy(asc(sql`lower(${labels.name})`));
}

export async function createLabel(actor: Actor, projectId: string, input: { name: string; color: string }) {
  requireActor(actor);
  const values = z
    .object({ name: z.string().trim().min(1, "Enter a label name.").max(30), color: z.enum(LABEL_COLORS) })
    .parse(input);
  await writableProject(db, actor, projectId);
  const [label] = await db.insert(labels).values({ ...values, projectId }).onConflictDoNothing().returning();
  if (!label) throw new AppError(`There is already a label called ${values.name}.`, 409);
  return label;
}

export async function deleteLabel(actor: Actor, labelId: string) {
  requireAdmin(actor);
  const label = await db.query.labels.findFirst({ where: eq(labels.id, labelId) });
  if (!label) throw notFound("Label");
  await writableProject(db, actor, label.projectId);
  await db.delete(labels).where(eq(labels.id, labelId));
}
