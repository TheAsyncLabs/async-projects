import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { db, type Tx } from "../db";
import { issuePullRequests, issues, projects, pullRequests, repoLinks, webhookDeliveries } from "../schema";
import { topPosition } from "../services/issues";
import { closedIssues, type IssueRef, mentionedIssues } from "./parse";

export function verifySignature(secret: string, body: string, header: string | null): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`);
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

const installation = z.object({ id: z.number() });
const pullRequestEvent = z.object({
  action: z.string(),
  installation,
  repository: z.object({ id: z.number(), full_name: z.string() }),
  pull_request: z.object({
    number: z.number(),
    title: z.string(),
    body: z.string().nullable(),
    html_url: z.string().refine((url) => url.startsWith("https://github.com/")),
    state: z.enum(["open", "closed"]),
    draft: z.boolean().default(false),
    merged_at: z.string().nullable(),
    updated_at: z.string(),
    user: z.object({ login: z.string() }).nullable(),
    head: z.object({ ref: z.string() }),
  }),
});
const installationEvent = z.object({ action: z.string(), installation });
const installationReposEvent = installationEvent.extend({
  repositories_removed: z.array(z.object({ id: z.number() })).default([]),
});
const repositoryEvent = z.object({
  action: z.string(),
  installation,
  repository: z.object({ id: z.number(), full_name: z.string() }),
});

/**
 * Handles one verified delivery. The delivery ID is stored in the same
 * transaction as its effects: a repeat does nothing, and a failure leaves no
 * trace, so GitHub's "Redeliver" button can try again.
 */
export async function handleDelivery(input: { deliveryId: string; event: string; payload: unknown }) {
  return db.transaction(async (tx) => {
    const [fresh] = await tx
      .insert(webhookDeliveries)
      .values({ deliveryId: input.deliveryId, event: input.event })
      .onConflictDoNothing()
      .returning();
    if (!fresh) return "duplicate" as const;
    await tx.delete(webhookDeliveries).where(lt(webhookDeliveries.receivedAt, new Date(Date.now() - 90 * 86_400_000)));

    switch (input.event) {
      case "pull_request":
        return handlePullRequest(tx, pullRequestEvent.parse(input.payload));
      case "installation": {
        const event = installationEvent.parse(input.payload);
        if (event.action !== "deleted") return "ignored" as const;
        await tx.delete(repoLinks).where(eq(repoLinks.installationId, event.installation.id));
        return "processed" as const;
      }
      case "installation_repositories": {
        const event = installationReposEvent.parse(input.payload);
        const removed = event.repositories_removed.map((repo) => repo.id);
        if (!removed.length) return "ignored" as const;
        await tx
          .delete(repoLinks)
          .where(and(eq(repoLinks.installationId, event.installation.id), inArray(repoLinks.repoId, removed)));
        return "processed" as const;
      }
      case "repository": {
        const event = repositoryEvent.parse(input.payload);
        if (event.action !== "renamed" && event.action !== "transferred") return "ignored" as const;
        await tx
          .update(repoLinks)
          .set({ repoFullName: event.repository.full_name })
          .where(and(eq(repoLinks.repoId, event.repository.id), eq(repoLinks.installationId, event.installation.id)));
        return "processed" as const;
      }
      default:
        return "ignored" as const;
    }
  });
}

async function handlePullRequest(tx: Tx, event: z.infer<typeof pullRequestEvent>) {
  const { pull_request: pr, repository } = event;

  // The boundary: only projects linked to this repo, through this installation.
  const linked = await tx
    .select({ id: projects.id, key: projects.key })
    .from(repoLinks)
    .innerJoin(projects, eq(projects.id, repoLinks.projectId))
    .where(
      and(
        eq(repoLinks.repoId, repository.id),
        eq(repoLinks.installationId, event.installation.id),
        isNull(projects.archivedAt),
      ),
    );
  if (!linked.length) return "ignored" as const;

  const text = { title: pr.title, body: pr.body, branch: pr.head.ref };
  const updatedAt = new Date(pr.updated_at);
  const mergedAt = pr.merged_at ? new Date(pr.merged_at) : null;
  const values = {
    title: pr.title.slice(0, 500),
    url: pr.html_url,
    author: pr.user?.login ?? "ghost",
    state: pr.state,
    draft: pr.draft,
    mergedAt,
    githubUpdatedAt: updatedAt,
  };

  await tx
    .insert(pullRequests)
    .values({ repoId: repository.id, number: pr.number, ...values })
    .onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(pullRequests)
    .where(and(eq(pullRequests.repoId, repository.id), eq(pullRequests.number, pr.number)))
    .for("update");

  // Deliveries can arrive out of order. An older one must not undo a newer one.
  if (row.githubUpdatedAt <= updatedAt) {
    await tx.update(pullRequests).set(values).where(eq(pullRequests.id, row.id));
    const mentioned = await findIssues(tx, linked, mentionedIssues(text));
    await tx.update(issuePullRequests).set({ mentioned: false }).where(eq(issuePullRequests.pullRequestId, row.id));
    for (const issue of mentioned)
      await tx
        .insert(issuePullRequests)
        .values({ issueId: issue.id, pullRequestId: row.id })
        .onConflictDoUpdate({
          target: [issuePullRequests.issueId, issuePullRequests.pullRequestId],
          set: { mentioned: true },
        });
  }

  if (event.action === "closed" && mergedAt) {
    for (const issue of await findIssues(tx, linked, closedIssues(text))) await closeIssue(tx, issue, row.id);
  }
  return "processed" as const;
}

/** Looks refs up inside the linked projects only; a key from any other project finds nothing. */
async function findIssues(tx: Tx, linked: { id: string; key: string }[], refs: IssueRef[]) {
  const conditions = refs.slice(0, 100).flatMap((ref) => {
    const project = linked.find((candidate) => candidate.key === ref.key);
    return project ? [and(eq(issues.projectId, project.id), eq(issues.number, ref.number))] : [];
  });
  if (!conditions.length) return [];
  return tx
    .select({ id: issues.id, projectId: issues.projectId, status: issues.status })
    .from(issues)
    .where(or(...conditions))
    .orderBy(issues.id)
    .for("update");
}

async function closeIssue(
  tx: Tx,
  issue: { id: string; projectId: string; status: (typeof issues.$inferSelect)["status"] },
  pullRequestId: string,
) {
  // Once per PR and issue. If someone reopens the issue, resending the event leaves it open.
  const [first] = await tx
    .insert(issuePullRequests)
    .values({ issueId: issue.id, pullRequestId, closedIssueAt: new Date() })
    .onConflictDoUpdate({
      target: [issuePullRequests.issueId, issuePullRequests.pullRequestId],
      set: { closedIssueAt: new Date() },
      setWhere: isNull(issuePullRequests.closedIssueAt),
    })
    .returning();
  if (!first || issue.status === "done") return;
  await tx
    .update(issues)
    .set({ status: "done", position: await topPosition(tx, issue.projectId, "done"), updatedAt: new Date() })
    .where(eq(issues.id, issue.id));
}
