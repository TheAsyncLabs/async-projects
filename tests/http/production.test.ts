import { type ChildProcess, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { db } from "@/server/db";
import { verificationTokens } from "@/server/schema";
import { addComment } from "@/server/services/comments";
import { createIssue } from "@/server/services/issues";
import { makeProject, makeUser } from "../helpers";

// The real production build, over real HTTP, as seen by someone without an account.
const PORT = 3200 + Math.floor(Math.random() * 500);
const origin = `http://localhost:${PORT}`;
let server: ChildProcess;
let log = "";

beforeAll(async () => {
  if (!existsSync(".next/BUILD_ID")) throw new Error("Run `npm run build` first, or use `npm run test:http`.");
  const user = await makeUser("admin", { name: "Secret Person", email: "invited@example.com" });
  const project = await makeProject("SEC");
  const issue = await createIssue(user, project.id, { title: "Secret title" });
  await addComment(user, issue.id, "Secret comment");

  const env = { ...process.env, NODE_ENV: "production", APP_URL: origin } as NodeJS.ProcessEnv;
  for (const name of ["RESEND_API_KEY", "BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID"]) env[name] = "";
  server = spawn("node_modules/.bin/next", ["start", "-H", "localhost", "-p", String(PORT)], { env });
  for (const stream of [server.stdout, server.stderr]) stream?.on("data", (chunk) => (log += chunk));
  for (let i = 0; i < 100; i++) {
    const up = await fetch(`${origin}/sign-in`).then(
      (response) => response.ok,
      () => false,
    );
    if (up) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The server did not start:\n${log}`);
});
afterAll(() => void server?.kill());

const cookies = ["", "authjs.session-token=made-up"];

test("no page shows anything without a valid session", async () => {
  const paths = ["/", "/p/SEC", "/p/SEC/list", "/p/SEC/settings", "/issues/SEC-1", "/inbox"];
  paths.push("/settings/members", "/settings/profile", "/projects/new");
  for (const cookie of cookies)
    for (const path of paths)
      for (const headers of [new Headers({ cookie }), new Headers({ cookie, RSC: "1" })]) {
        const response = await fetch(origin + path, { headers, redirect: "manual" });
        expect(await response.text(), `${path} with "${cookie}"`).not.toMatch(/Secret|invited@example/);
        if (!cookie) expect(response.headers.get("location")).toContain("/sign-in");
      }
});

test("files and uploads need a session", async () => {
  for (const cookie of cookies) {
    expect((await fetch(`${origin}/api/attachments/any`, { headers: { cookie } })).status).toBe(401);
    const body = new FormData();
    body.set("file", new File(["x"], "x.txt"));
    const upload = await fetch(`${origin}/api/issues/any/attachments`, { method: "POST", body, headers: { cookie, origin } });
    expect(upload.status).toBe(401);
  }
});

async function askForLink(email: string) {
  const csrf = await fetch(`${origin}/api/auth/csrf`);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const cookie = csrf.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const response = await fetch(`${origin}/api/auth/signin/email`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie },
    body: new URLSearchParams({ email, csrfToken, callbackUrl: origin }),
  });
  return response.headers.get("location");
}

test("a stranger gets the usual answer but no token, and production never logs a link", async () => {
  expect(await askForLink("stranger@example.com")).toBe(`${origin}/api/auth/verify-request?provider=email&type=email`);
  expect(await db.select().from(verificationTokens)).toHaveLength(0);
  // Without Resend, an invited person gets an error rather than a link in the log.
  await askForLink("invited@example.com");
  expect(log).toContain("RESEND_API_KEY is not set");
  expect(log).not.toMatch(/sign-in\/confirm|token=/);
});

test("the webhook checks signatures over HTTP", async () => {
  const body = JSON.stringify({ zen: "Hi" });
  const post = (signature: string) =>
    fetch(`${origin}/api/github/webhook`, {
      method: "POST",
      body,
      headers: { "x-hub-signature-256": signature, "x-github-event": "ping", "x-github-delivery": crypto.randomUUID() },
    });
  expect((await post(`sha256=${"0".repeat(64)}`)).status).toBe(401);
  const good = `sha256=${createHmac("sha256", process.env.GITHUB_WEBHOOK_SECRET!).update(body).digest("hex")}`;
  expect((await post(good)).status).toBe(200);
});

test("security headers are set", async () => {
  const response = await fetch(`${origin}/sign-in`);
  expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("x-robots-tag")).toContain("noindex");
});
