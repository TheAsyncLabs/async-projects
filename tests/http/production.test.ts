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
const origin = `http://localhost:${PORT}`; // signs in with GitHub only
const emailOrigin = `http://localhost:${PORT + 1}`; // signs in with email only
const servers: ChildProcess[] = [];
let log = "";

async function startServer(address: string, settings: Record<string, string>) {
  const cleared = ["RESEND_API_KEY", "EMAIL_FROM", "AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET", "BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID"];
  const env = {
    ...process.env,
    ...Object.fromEntries(cleared.map((name) => [name, ""])),
    NODE_ENV: "production",
    APP_URL: address,
    ...settings,
  } as NodeJS.ProcessEnv;
  const server = spawn("node_modules/.bin/next", ["start", "-H", "localhost", "-p", new URL(address).port], { env });
  servers.push(server);
  for (const stream of [server.stdout, server.stderr]) stream?.on("data", (chunk) => (log += chunk));
  for (let i = 0; i < 100; i++) {
    const up = await fetch(`${address}/sign-in`).then(
      (response) => response.ok,
      () => false,
    );
    if (up) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The server did not start:\n${log}`);
}

beforeAll(async () => {
  if (!existsSync(".next/BUILD_ID")) throw new Error("Run `npm run build` first, or use `npm run test:http`.");
  const user = await makeUser("admin", { name: "Secret Person", email: "invited@example.com" });
  const project = await makeProject("SEC");
  const issue = await createIssue(user, project.id, { title: "Secret title" });
  await addComment(user, issue.id, "Secret comment");

  await Promise.all([
    startServer(origin, { AUTH_GITHUB_ID: "test-client", AUTH_GITHUB_SECRET: "test-secret" }),
    startServer(emailOrigin, { RESEND_API_KEY: "test-key", EMAIL_FROM: "Test <test@example.com>" }),
  ]);
});
afterAll(() => servers.forEach((server) => server.kill()));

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

async function startSignIn(address: string, provider: string, fields: Record<string, string> = {}) {
  const csrf = await fetch(`${address}/api/auth/csrf`);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const cookie = csrf.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const response = await fetch(`${address}/api/auth/signin/${provider}`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie },
    body: new URLSearchParams({ ...fields, csrfToken, callbackUrl: address }),
  });
  return response.headers.get("location") ?? "";
}

test("with GitHub only, email sign-in is off everywhere, not just hidden", async () => {
  const page = await (await fetch(`${origin}/sign-in`)).text();
  expect(page).toContain("Continue with GitHub");
  expect(page).not.toContain('type="email"');
  expect(Object.keys(await (await fetch(`${origin}/api/auth/providers`)).json())).toEqual(["github"]);

  const github = new URL(await startSignIn(origin, "github"));
  expect(github.origin + github.pathname).toBe("https://github.com/login/oauth/authorize");
  expect(github.searchParams.get("redirect_uri")).toBe(`${origin}/api/auth/callback/github`);

  // An invited person cannot get a link by calling the endpoint directly either.
  expect(await startSignIn(origin, "email", { email: "invited@example.com" })).not.toContain("verify-request");
  expect(await db.select().from(verificationTokens)).toHaveLength(0);
  expect(log).not.toMatch(/sign-in\/confirm|token=/);
});

test("with email on, a stranger gets the usual answer but no token", async () => {
  const page = await (await fetch(`${emailOrigin}/sign-in`)).text();
  expect(page).toContain('type="email"');
  expect(page).not.toContain("Continue with GitHub");
  expect(await startSignIn(emailOrigin, "email", { email: "stranger@example.com" })).toBe(
    `${emailOrigin}/api/auth/verify-request?provider=email&type=email`,
  );
  expect(await db.select().from(verificationTokens)).toHaveLength(0);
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
