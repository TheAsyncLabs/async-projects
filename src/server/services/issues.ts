import { and, asc, count, desc, eq, exists, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { DONE_COLUMN_LIMIT, PERSON_STATUS_LIMIT, PRIORITIES, STATUSES, TYPES, type Status } from "@/lib/constants";
import { parseIssueRef } from "@/lib/issue-ref";
import { db, type Tx } from "../db";
import { AppError, forbidden, notFound } from "../errors";
import {
  attachments,
  comments,
  issueLabels,
  issuePullRequests,
  issues,
  labels,
  projects,
  pullRequests,
  users,
} from "../schema";
import { deleteFile } from "../storage";
import { type Actor, canSee, readableProject, requireActor, requireAdmin, visibleTo, writableProject } from "./access";

const GAP = 1024;

const fields = {
  type: z.enum(TYPES),
  status: z.enum(STATUSES),
  priority: z.enum(PRIORITIES),
  title: z.string().trim().min(1, "Enter a title.").max(200, "Keep the title under 200 characters."),
  description: z.string().max(50_000, "The description is too long."),
  assigneeId: z.string().max(64).nullable(),
  labelIds: z.array(z.string().max(64)).max(20, "Use at most 20 labels."),
};

const createSchema = z.object({
  type: fields.type.default("task"),
  status: fields.status.default("todo"),
  priority: fields.priority.default("none"),
  title: fields.title,
  description: fields.description.default(""),
  assigneeId: fields.assigneeId.default(null),
  labelIds: fields.labelIds.default([]),
  parentId: z.string().max(64).nullable().default(null),
});
const updateSchema = z.object(fields).partial();

export type CreateIssueInput = z.input<typeof createSchema>;
export type UpdateIssueInput = z.input<typeof updateSchema>;

async function assertAssignable(tx: Tx, project: { id: string; private: boolean }, assigneeId: string | null | undefined) {
  if (!assigneeId) return;
  const [person] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, assigneeId), canSee(project)));
  if (!person) throw new AppError("That person does not have access to this project.");
}

async function setLabels(tx: Tx, issueId: string, projectId: string, labelIds: string[]) {
  const wanted = [...new Set(labelIds)];
  if (wanted.length) {
    const found = await tx
      .select({ id: labels.id })
      .from(labels)
      .where(and(inArray(labels.id, wanted), eq(labels.projectId, projectId)));
    if (found.length !== wanted.length) throw new AppError("One of those labels is not in this project.");
  }
  await tx.delete(issueLabels).where(eq(issueLabels.issueId, issueId));
  if (wanted.length) await tx.insert(issueLabels).values(wanted.map((labelId) => ({ issueId, labelId })));
}

/** A position above everything else in the column. */
export async function topPosition(tx: Tx, projectId: string, status: Status) {
  const [row] = await tx
    .select({ lowest: sql<number | null>`min(${issues.position})` })
    .from(issues)
    .where(and(eq(issues.projectId, projectId), eq(issues.status, status)));
  return (row.lowest ?? GAP) - GAP;
}

export async function createIssue(actor: Actor, projectId: string, input: CreateIssueInput) {
  requireActor(actor);
  const { labelIds, ...values } = createSchema.parse(input);
  return db.transaction(async (tx) => {
    await readableProject(tx, actor, projectId);
    // This update locks the project row until commit. Issues created at the same
    // moment queue here, so each gets the next number and a rollback leaves no gap.
    const [project] = await tx
      .update(projects)
      .set({ lastIssueNumber: sql`${projects.lastIssueNumber} + 1` })
      .where(eq(projects.id, projectId))
      .returning();
    if (!project) throw notFound("Project");
    if (project.archivedAt) throw forbidden("This project is archived. An admin can restore it.");
    await assertAssignable(tx, project, values.assigneeId);
    if (values.parentId) {
      const parent = await tx.query.issues.findFirst({
        where: and(eq(issues.id, values.parentId), eq(issues.projectId, projectId)),
      });
      if (!parent) throw notFound("Parent issue");
    }
    const [issue] = await tx
      .insert(issues)
      .values({
        ...values,
        projectId,
        number: project.lastIssueNumber,
        creatorId: actor.id,
        position: await topPosition(tx, projectId, values.status),
      })
      .returning();
    if (labelIds.length) await setLabels(tx, issue.id, projectId, labelIds);
    return { ...issue, ref: `${project.key}-${issue.number}` };
  });
}

async function lockIssue(tx: Tx, actor: Actor, issueId: string) {
  const [issue] = await tx.select().from(issues).where(eq(issues.id, issueId)).for("update");
  if (!issue) throw notFound("Issue");
  return { issue, project: await writableProject(tx, actor, issue.projectId, "Issue") };
}

export async function updateIssue(actor: Actor, issueId: string, input: UpdateIssueInput) {
  requireActor(actor);
  const { labelIds, ...changes } = updateSchema.parse(input);
  await db.transaction(async (tx) => {
    const { issue, project } = await lockIssue(tx, actor, issueId);
    await assertAssignable(tx, project, changes.assigneeId);
    const position =
      changes.status && changes.status !== issue.status
        ? { position: await topPosition(tx, issue.projectId, changes.status) }
        : {};
    await tx
      .update(issues)
      .set({ ...changes, ...position, updatedAt: new Date() })
      .where(eq(issues.id, issueId));
    if (labelIds) await setLabels(tx, issueId, issue.projectId, labelIds);
  });
}

/** Makes an issue a sub-issue of another in the same project, given as "WEB-12" or "12". Null takes it back out. */
export async function setParent(actor: Actor, issueId: string, parentRef: string | null) {
  requireActor(actor);
  const wanted = z.string().trim().max(20).nullable().parse(parentRef);
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ projectId: issues.projectId }).from(issues).where(eq(issues.id, issueId));
    if (!found) throw notFound("Issue");
    // Locking the project stops two people from closing a loop from both ends at once.
    await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, found.projectId)).for("update");
    const { issue, project } = await lockIssue(tx, actor, issueId);

    let parentId: string | null = null;
    if (wanted !== null) {
      const parsed = parseIssueRef(/^\d+$/.test(wanted) ? `${project.key}-${wanted}` : wanted);
      if (!parsed) throw new AppError(`Enter an issue like ${project.key}-12.`);
      if (parsed.key !== project.key) throw new AppError(`The parent has to be in this project, like ${project.key}-12.`);
      const parent = await tx.query.issues.findFirst({
        where: and(eq(issues.projectId, project.id), eq(issues.number, parsed.number)),
      });
      if (!parent) throw notFound(`${project.key}-${parsed.number}`);
      if (parent.id === issueId) throw new AppError("An issue cannot be its own parent.");
      const { rows: loop } = await tx.execute(sql`
        with recursive above as (
          select id, parent_id from issues where id = ${parent.id}
          union
          select i.id, i.parent_id from issues i join above on i.id = above.parent_id
        )
        select 1 from above where id = ${issueId}`);
      if (loop.length) throw new AppError(`${project.key}-${parsed.number} is already below this issue.`, 409);
      parentId = parent.id;
    }
    if (parentId !== issue.parentId)
      await tx.update(issues).set({ parentId, updatedAt: new Date() }).where(eq(issues.id, issueId));
  });
}

/** Drops an issue into a column, just above `beforeId`, or at the bottom when that is null. */
export async function moveIssue(actor: Actor, issueId: string, input: { status: Status; beforeId: string | null }) {
  requireActor(actor);
  const { status, beforeId } = z
    .object({ status: fields.status, beforeId: z.string().max(64).nullable() })
    .parse(input);
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ projectId: issues.projectId }).from(issues).where(eq(issues.id, issueId));
    if (!found) throw notFound("Issue");
    // Locking the project keeps two people's drags in the same column consistent.
    await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, found.projectId)).for("update");
    const { issue } = await lockIssue(tx, actor, issueId);
    const column = await tx
      .select({ id: issues.id, position: issues.position })
      .from(issues)
      .where(and(eq(issues.projectId, issue.projectId), eq(issues.status, status), ne(issues.id, issueId)))
      .orderBy(asc(issues.position), asc(issues.number));

    // If the neighbour has moved away in the meantime, fall back to the bottom.
    const neighbour = beforeId ? column.findIndex((row) => row.id === beforeId) : -1;
    const index = neighbour === -1 ? column.length : neighbour;
    const above = column[index - 1]?.position;
    const below = column[index]?.position;

    let position: number;
    if (above === undefined && below === undefined) position = 0;
    else if (above === undefined) position = below! - GAP;
    else if (below === undefined) position = above + GAP;
    else position = (above + below) / 2;

    if (above !== undefined && below !== undefined && (position <= above || position >= below)) {
      // No room left between the neighbours: space the whole column out again.
      const ids = column.map((row) => row.id);
      ids.splice(index, 0, issueId);
      for (const [i, id] of ids.entries()) await tx.update(issues).set({ position: i * GAP }).where(eq(issues.id, id));
      position = index * GAP;
    }
    await tx
      .update(issues)
      .set({ position, status, ...(status !== issue.status && { updatedAt: new Date() }) })
      .where(eq(issues.id, issueId));
  });
}

export async function deleteIssue(actor: Actor, issueId: string) {
  requireActor(actor);
  const { files, projectKey } = await db.transaction(async (tx) => {
    const { issue, project } = await lockIssue(tx, actor, issueId);
    if (issue.creatorId !== actor.id && actor.role !== "admin")
      throw forbidden("Only the person who created an issue, or an admin, can delete it.");
    const rows = await tx
      .select({ key: attachments.storageKey })
      .from(attachments)
      .where(eq(attachments.issueId, issueId));
    await tx.delete(issues).where(eq(issues.id, issueId));
    return { files: rows, projectKey: project.key };
  });
  await Promise.all(files.map((file) => deleteFile(file.key)));
  return projectKey;
}

// ---------------------------------------------------------------- reading

const summary = {
  id: issues.id,
  number: issues.number,
  ref: sql<string>`${projects.key} || '-' || ${issues.number}`,
  title: issues.title,
  type: issues.type,
  status: issues.status,
  priority: issues.priority,
  updatedAt: issues.updatedAt,
  parentRef: sql<string | null>`(select ${projects.key} || '-' || p.number from issues p where p.id = ${issues.parentId})`,
  subIssues: sql<number>`(select count(*)::int from issues c where c.parent_id = ${issues.id})`,
  subIssuesDone: sql<number>`(select count(*)::int from issues c where c.parent_id = ${issues.id} and c.status = 'done')`,
  assignee: { id: users.id, name: users.name, handle: users.handle, image: users.image },
};

const selectSummaries = () =>
  db
    .select(summary)
    .from(issues)
    .innerJoin(projects, eq(projects.id, issues.projectId))
    .leftJoin(users, eq(users.id, issues.assigneeId))
    .$dynamic();

async function withLabels<T extends { id: string }>(rows: T[]) {
  const all = rows.length
    ? await db
        .select({ issueId: issueLabels.issueId, id: labels.id, name: labels.name, color: labels.color })
        .from(issueLabels)
        .innerJoin(labels, eq(labels.id, issueLabels.labelId))
        .where(
          inArray(
            issueLabels.issueId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(labels.name))
    : [];
  const byIssue = Map.groupBy(all, (label) => label.issueId);
  return rows.map((row) => ({
    ...row,
    labels: (byIssue.get(row.id) ?? []).map(({ id, name, color }) => ({ id, name, color })),
  }));
}

export type IssueSummary = Awaited<ReturnType<typeof listIssues>>["issues"][number];

export async function getBoard(actor: Actor, projectId: string) {
  requireActor(actor);
  await readableProject(db, actor, projectId);
  const inProject = eq(issues.projectId, projectId);
  const [open, done] = await Promise.all([
    selectSummaries()
      .where(and(inProject, ne(issues.status, "done")))
      .orderBy(asc(issues.position), asc(issues.number)),
    selectSummaries()
      .where(and(inProject, eq(issues.status, "done")))
      .orderBy(asc(issues.position), asc(issues.number))
      .limit(DONE_COLUMN_LIMIT + 1),
  ]);
  return {
    issues: await withLabels([...open, ...done.slice(0, DONE_COLUMN_LIMIT)]),
    moreDone: done.length > DONE_COLUMN_LIMIT,
  };
}

const PAGE_SIZE = 50;

export type IssueFilters = {
  q?: string;
  status?: string;
  type?: string;
  priority?: string;
  assignee?: string;
  label?: string;
  page?: number;
};

const oneOf = <T extends string>(options: readonly T[], value: string | undefined) =>
  options.find((option) => option === value);

export async function listIssues(actor: Actor, projectId: string, filters: IssueFilters = {}) {
  requireActor(actor);
  await readableProject(db, actor, projectId);
  const where: (SQL | undefined)[] = [eq(issues.projectId, projectId)];

  const q = filters.q?.trim().slice(0, 200);
  if (q) {
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    const number = /^(?:[a-z][a-z0-9]*-)?#?(\d{1,9})$/i.exec(q)?.[1];
    where.push(
      or(
        ilike(issues.title, pattern),
        ilike(issues.description, pattern),
        number ? eq(issues.number, Number(number)) : undefined,
      ),
    );
  }
  const status = oneOf(STATUSES, filters.status);
  if (status) where.push(eq(issues.status, status));
  else if (filters.status === "open") where.push(ne(issues.status, "done"));
  const type = oneOf(TYPES, filters.type);
  if (type) where.push(eq(issues.type, type));
  const priority = oneOf(PRIORITIES, filters.priority);
  if (priority) where.push(eq(issues.priority, priority));
  if (filters.assignee === "none") where.push(isNull(issues.assigneeId));
  else if (filters.assignee) where.push(eq(issues.assigneeId, filters.assignee === "me" ? actor.id : filters.assignee));
  if (filters.label)
    where.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(issueLabels)
          .where(and(eq(issueLabels.issueId, issues.id), eq(issueLabels.labelId, filters.label))),
      ),
    );

  const page = Math.min(Math.max(1, Math.trunc(filters.page ?? 1) || 1), 10_000);
  const rows = await selectSummaries()
    .where(and(...where))
    .orderBy(desc(issues.updatedAt), desc(issues.number))
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);
  return { issues: await withLabels(rows.slice(0, PAGE_SIZE)), page, hasMore: rows.length > PAGE_SIZE };
}

export async function listAssignedToMe(actor: Actor) {
  requireActor(actor);
  const rows = await selectSummaries()
    .where(and(visibleTo(actor), eq(issues.assigneeId, actor.id), ne(issues.status, "done"), isNull(projects.archivedAt)))
    .orderBy(asc(issues.priority), desc(issues.updatedAt))
    .limit(50);
  return withLabels(rows);
}

/** Work that counts: everything solved, and open issues outside archived projects. */
const counted = or(eq(issues.status, "done"), isNull(projects.archivedAt));

/** How many issues each person has in each status. The row without a person is the unassigned work. */
export async function getTeamStatus(actor: Actor) {
  requireAdmin(actor);
  const [people, totals] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, handle: users.handle, image: users.image, deactivatedAt: users.deactivatedAt })
      .from(users)
      .orderBy(asc(users.name)),
    db
      .select({ assigneeId: issues.assigneeId, status: issues.status, total: count() })
      .from(issues)
      .innerJoin(projects, eq(projects.id, issues.projectId))
      .where(counted)
      .groupBy(issues.assigneeId, issues.status),
  ]);
  const countsFor = (personId: string | null) => {
    const counts: Record<Status, number> = { todo: 0, in_progress: 0, in_review: 0, done: 0 };
    for (const row of totals) if (row.assigneeId === personId) counts[row.status] = row.total;
    return { counts, open: counts.todo + counts.in_progress + counts.in_review };
  };
  const rows = people.map(({ deactivatedAt, ...person }) => ({ person, left: deactivatedAt !== null, ...countsFor(person.id) }));
  return {
    // Someone who left only matters while they still hold open work.
    people: rows.filter((row) => !row.left || row.open > 0),
    unassigned: countsFor(null),
  };
}

/** One person's issues in every project, newest change first. Null lists the unassigned ones. */
export async function getPersonStatus(actor: Actor, personId: string | null) {
  requireAdmin(actor);
  const person = personId ? await db.query.users.findFirst({ where: eq(users.id, personId) }) : null;
  if (personId && !person) throw notFound("Member");
  const mine = personId ? eq(issues.assigneeId, personId) : isNull(issues.assigneeId);
  const columns = await Promise.all(
    STATUSES.map(async (status) => {
      const rows = await selectSummaries()
        .where(and(mine, eq(issues.status, status), counted))
        .orderBy(desc(issues.updatedAt), desc(issues.number))
        .limit(PERSON_STATUS_LIMIT + 1);
      return { status, issues: await withLabels(rows.slice(0, PERSON_STATUS_LIMIT)), hasMore: rows.length > PERSON_STATUS_LIMIT };
    }),
  );
  return {
    person: person ? { id: person.id, name: person.name, handle: person.handle, image: person.image } : null,
    columns,
  };
}

export async function getIssue(actor: Actor, ref: string) {
  requireActor(actor);
  const parsed = parseIssueRef(ref);
  if (!parsed) throw notFound("Issue");
  const [row] = await db
    .select({ issue: issues, project: projects })
    .from(issues)
    .innerJoin(projects, eq(projects.id, issues.projectId))
    .where(and(eq(projects.key, parsed.key), eq(issues.number, parsed.number), visibleTo(actor)));
  if (!row) throw notFound("Issue");
  const { issue, project } = row;

  const person = { id: users.id, name: users.name, handle: users.handle, image: users.image };
  const [[creator], chosen, thread, files, pulls, [parent], children] = await Promise.all([
    db
      .select(person)
      .from(users)
      .where(eq(users.id, issue.creatorId ?? "")),
    db
      .select({ id: issueLabels.labelId })
      .from(issueLabels)
      .where(eq(issueLabels.issueId, issue.id)),
    db
      .select({
        id: comments.id,
        body: comments.body,
        createdAt: comments.createdAt,
        editedAt: comments.editedAt,
        author: person,
      })
      .from(comments)
      .leftJoin(users, eq(users.id, comments.authorId))
      .where(eq(comments.issueId, issue.id))
      .orderBy(asc(comments.createdAt)),
    db
      .select({
        id: attachments.id,
        filename: attachments.filename,
        contentType: attachments.contentType,
        size: attachments.size,
        uploaderId: attachments.uploaderId,
      })
      .from(attachments)
      .where(eq(attachments.issueId, issue.id))
      .orderBy(asc(attachments.createdAt)),
    db
      .select({
        id: pullRequests.id,
        number: pullRequests.number,
        title: pullRequests.title,
        url: pullRequests.url,
        author: pullRequests.author,
        state: pullRequests.state,
        draft: pullRequests.draft,
        mergedAt: pullRequests.mergedAt,
      })
      .from(issuePullRequests)
      .innerJoin(pullRequests, eq(pullRequests.id, issuePullRequests.pullRequestId))
      .where(and(eq(issuePullRequests.issueId, issue.id), eq(issuePullRequests.mentioned, true)))
      .orderBy(desc(pullRequests.number)),
    db
      .select({ number: issues.number, title: issues.title })
      .from(issues)
      .where(eq(issues.id, issue.parentId ?? "")),
    selectSummaries().where(eq(issues.parentId, issue.id)).orderBy(asc(issues.number)),
  ]);
  return {
    ...issue,
    ref: `${project.key}-${issue.number}`,
    project,
    creator: creator ?? null,
    parent: parent ? { ref: `${project.key}-${parent.number}`, title: parent.title } : null,
    subIssues: await withLabels(children),
    labelIds: chosen.map((label) => label.id),
    comments: thread,
    attachments: files,
    pullRequests: pulls,
  };
}
