import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import nextEnv from "@next/env";
import { runMigrations } from "./run-migrations";
import { startPostgres } from "./local-postgres";

nextEnv.loadEnvConfig(process.cwd(), true);
mkdirSync(".local", { recursive: true });

const env: NodeJS.ProcessEnv = { ...process.env };
let stop = async () => {};

if (!env.DATABASE_URL) {
  const local = await startPostgres({ dir: ".local/postgres", port: 54329, database: "async_projects", persistent: true });
  env.DATABASE_URL = local.url;
  stop = local.stop;
  await runMigrations(local.url);
  console.log("Local Postgres is running on port 54329 (data in .local/postgres).");
}

if (!env.AUTH_SECRET) {
  const file = ".local/auth-secret";
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  env.AUTH_SECRET = readFileSync(file, "utf8");
}

if (!env.INITIAL_ADMIN_EMAIL) {
  env.INITIAL_ADMIN_EMAIL = "admin@example.com";
  console.log("INITIAL_ADMIN_EMAIL is not set. Sign in as admin@example.com; the link appears in this log.");
}

// Local only by default. To try it on a phone: npm run dev -- -H 0.0.0.0
const args = process.argv.slice(2);
if (!args.some((arg) => arg === "-H" || arg.startsWith("--hostname"))) args.push("-H", "localhost");
const next = spawn("node_modules/.bin/next", ["dev", ...args], { stdio: "inherit", env });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => next.kill(signal));
next.on("exit", async (code) => {
  await stop();
  process.exit(code ?? 0);
});
