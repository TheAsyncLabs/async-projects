import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeAll, expect, test } from "vitest";
import { POST } from "@/app/api/github/webhook/route";
import { db } from "@/server/db";
import { closedIssues, mentionedIssues } from "@/server/github/parse";
import { issues, projects, pullRequests, repoLinks, webhookDeliveries } from "@/server/schema";
import { createIssue, getIssue, updateIssue } from "@/server/services/issues";
import { linkRepo } from "@/server/services/repo-links";
import { setArchived } from "@/server/services/projects";
import { makeProject, makeRepoLink, makeUser } from "./helpers";

const SECRET = "test-webhook-secret";
let user: Awaited<ReturnType<typeof makeUser>>;

beforeAll(async () => {
  user = await makeUser("admin");
  const web = await makeProject("WEB");
  const app = await makeProject("APP");
  await makeRepoLink(web.id, 100);
  await makeRepoLink(app.id, 200, 2);
  for (const project of [web, app]) for (let i = 1; i <= 9; i++) await createIssue(user, project.id, { title: `Issue ${i}` });
});

function prEvent(pr: Record<string, unknown> = {}, rest: Record<string, unknown> = {}) {
  const merged = pr.merged_at !== undefined && pr.merged_at !== null;
  return {
    action: merged ? "closed" : "opened",
    installation: { id: 1 },
    repository: { id: 100, full_name: "example/repo-100" },
    pull_request: {
      number: 1,
      title: "A change",
      body: null,
      html_url: "https://github.com/example/repo-100/pull/1",
      state: merged ? "closed" : "open",
      draft: false,
      merged_at: null,
      updated_at: "2026-01-01T10:00:00Z",
      user: { login: "octocat" },
      head: { ref: "some-branch" },
      ...pr,
    },
    ...rest,
  };
}
const merged = { merged_at: "2026-01-01T11:00:00Z", updated_at: "2026-01-01T11:00:00Z" };

async function deliver(payload: unknown, options: { id?: string; event?: string; signature?: string | null } = {}) {
  const body = JSON.stringify(payload);
  const signature =
    options.signature === undefined
      ? `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`
      : options.signature;
  const response = await POST(
    new NextRequest("http://localhost/api/github/webhook", {
      method: "POST",
      body,
      headers: {
        "x-github-delivery": options.id ?? crypto.randomUUID(),
        "x-github-event": options.event ?? "pull_request",
        ...(signature && { "x-hub-signature-256": signature }),
      },
    }),
  );
  return { status: response.status, ...((await response.json()) as { result?: string; error?: string }) };
}
const status = async (ref: string) => (await getIssue(user, ref)).status;

test("a merged PR that says Fixes moves the issue to Done; other mentions only show the PR", async () => {
  await deliver(prEvent({ body: "Fixes WEB-1. See WEB-2." }));
  expect(await status("WEB-1")).toBe("todo");
  expect((await getIssue(user, "WEB-2")).pullRequests).toMatchObject([{ number: 1, state: "open", mergedAt: null }]);

  expect(await deliver(prEvent({ body: "Fixes WEB-1. See WEB-2.", ...merged }))).toMatchObject({ status: 200, result: "processed" });
  expect(await status("WEB-1")).toBe("done");
  expect(await status("WEB-2")).toBe("todo");
  expect((await getIssue(user, "WEB-1")).pullRequests).toMatchObject([{ number: 1, state: "closed" }]);
});

test("a PR closed without merging changes nothing", async () => {
  await deliver(prEvent({ number: 2, body: "Fixes WEB-3", state: "closed" }, { action: "closed" }));
  expect(await status("WEB-3")).toBe("todo");
});

test("forged, altered and unsigned deliveries are refused and leave no trace", async () => {
  const payload = prEvent({ number: 3, body: "Fixes WEB-3", ...merged });
  const sign = (secret: string, body: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const before = await db.select().from(webhookDeliveries);
  for (const signature of [
    null,
    "",
    "sha256=",
    `sha256=${"0".repeat(64)}`,
    sign("wrong-secret", JSON.stringify(payload)),
    sign(SECRET, JSON.stringify(prEvent())),
    sign(SECRET, JSON.stringify(payload)).replace("sha256=", "sha1="),
  ])
    expect((await deliver(payload, { signature })).status).toBe(401);
  expect(await status("WEB-3")).toBe("todo");
  expect(await db.select().from(pullRequests).where(eq(pullRequests.number, 3))).toHaveLength(0);
  expect(await db.select().from(webhookDeliveries)).toHaveLength(before.length);
});

test("without a configured secret every delivery is refused", async () => {
  delete process.env.GITHUB_WEBHOOK_SECRET;
  const emptySecret = `sha256=${createHmac("sha256", "").update(JSON.stringify(prEvent())).digest("hex")}`;
  expect((await deliver(prEvent(), { signature: emptySecret })).status).toBe(503);
  process.env.GITHUB_WEBHOOK_SECRET = SECRET;
});

test("a repeated delivery does nothing, even in parallel or under a new ID", async () => {
  const payload = prEvent({ number: 4, body: "Fixes WEB-4", ...merged });
  const results = await Promise.all(Array.from({ length: 5 }, () => deliver(payload, { id: "same-delivery" })));
  expect(results.map((result) => result.result).sort()).toEqual(["duplicate", "duplicate", "duplicate", "duplicate", "processed"]);
  expect(await status("WEB-4")).toBe("done");

  // Someone reopens it. Neither a redelivery nor a replay with a fresh ID may close it again.
  const issue = await getIssue(user, "WEB-4");
  await updateIssue(user, issue.id, { status: "in_progress" });
  expect((await deliver(payload, { id: "same-delivery" })).result).toBe("duplicate");
  await deliver(payload);
  expect(await status("WEB-4")).toBe("in_progress");
  expect((await getIssue(user, "WEB-4")).pullRequests).toHaveLength(1);
});

test("a repo can only touch projects linked to it through the same installation", async () => {
  // WEB's repo naming APP's issue, and an unknown repo naming WEB's.
  await deliver(prEvent({ number: 5, body: "Fixes APP-1 and fixes WEB-5", ...merged }));
  expect(await status("APP-1")).toBe("todo");
  expect((await getIssue(user, "APP-1")).pullRequests).toHaveLength(0);
  expect(await status("WEB-5")).toBe("done");
  const unknown = { repository: { id: 999, full_name: "example/other" } };
  expect((await deliver(prEvent({ number: 6, body: "Fixes WEB-6", ...merged }, unknown))).result).toBe("ignored");
  expect((await deliver(prEvent({ number: 6, body: "Fixes WEB-6", ...merged }, { installation: { id: 77 } }))).result).toBe("ignored");
  expect(await status("WEB-6")).toBe("todo");
});

test("late deliveries do not overwrite newer ones, but a late merge still counts", async () => {
  await deliver(prEvent({ number: 7, title: "Newest WEB-7", body: "Fixes WEB-7", ...merged, updated_at: "2026-01-02T00:00:00Z" }, { action: "edited" }));
  expect(await status("WEB-7")).toBe("todo");
  await deliver(prEvent({ number: 7, title: "Old title", body: "Fixes WEB-7", ...merged }));
  expect(await status("WEB-7")).toBe("done");
  await deliver(prEvent({ number: 7, title: "Oldest" }));
  expect((await getIssue(user, "WEB-7")).pullRequests).toMatchObject([{ title: "Newest WEB-7", state: "closed" }]);
});

test("removing the mention or the installation removes the link", async () => {
  await deliver(prEvent({ number: 8, title: "WEB-8" }));
  await deliver(prEvent({ number: 8, title: "Nothing", updated_at: "2026-01-01T12:00:00Z" }, { action: "edited" }));
  expect((await getIssue(user, "WEB-8")).pullRequests).toHaveLength(0);

  const removed = { action: "removed", installation: { id: 2 }, repositories_removed: [{ id: 200 }] };
  await deliver(removed, { event: "installation_repositories" });
  expect(await db.select().from(repoLinks).where(eq(repoLinks.repoId, 200))).toHaveLength(0);
});

test("a malformed payload is refused and can be delivered again", async () => {
  expect((await deliver({ action: "opened" }, { id: "retry-me" })).status).toBe(400);
  expect(await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.deliveryId, "retry-me"))).toHaveLength(0);
  expect((await deliver({ zen: "Hi" }, { event: "ping" })).status).toBe(200);
});

test("archived projects are left alone, and linking trusts GitHub rather than the browser", async () => {
  const old = await makeProject("OLD");
  await makeRepoLink(old.id, 100);
  await createIssue(user, old.id, { title: "Old" });
  await setArchived(user, old.id, true);
  await deliver(prEvent({ number: 9, body: "Fixes OLD-1", ...merged }));
  expect(await status("OLD-1")).toBe("todo");

  const project = await makeProject("NEW");
  const repos = async () => [{ id: 5, fullName: "example/five", installationId: 3 }];
  await expect(linkRepo(user, project.id, 6, repos)).rejects.toThrow("not installed");
  await linkRepo(user, project.id, 5, repos);
  const [link] = await db.select().from(repoLinks).where(eq(repoLinks.projectId, project.id));
  expect(link).toMatchObject({ repoId: 5, repoFullName: "example/five", installationId: 3 });
  expect(await db.select().from(issues).innerJoin(projects, and(eq(projects.id, issues.projectId), eq(projects.key, "NEW")))).toHaveLength(0);
});

test("issue references are read the way people write them", () => {
  const closes = (body: string, title = "") => closedIssues({ title, body }).map((ref) => `${ref.key}-${ref.number}`);
  expect(closes("Fixes WEB-12")).toEqual(["WEB-12"]);
  expect(closes("closes: web-3\nresolved APP-4")).toEqual(["WEB-3", "APP-4"]);
  expect(closes("<!-- Fixes WEB-12 -->")).toEqual([]);
  expect(closes("prefixes WEB-12, Fixes WEB-012, Fixes WEB-1x, fixes nothing WEB-9")).toEqual([]);
  expect(closes("Fixes WEB-120")).toEqual(["WEB-120"]);
  const mentions = mentionedIssues({ title: "WEB-1 (APP-2)", body: "not MYWEB2WEB-3", branch: "sam/web-4-login" });
  expect(mentions.map((ref) => `${ref.key}-${ref.number}`)).toEqual(["WEB-1", "APP-2", "WEB-4"]);
});
