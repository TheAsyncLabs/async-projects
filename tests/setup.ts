import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { afterAll, inject } from "vitest";

// Every test file gets its own copy of the migrated database.
const template = inject("postgresUrl");
const name = `test_${crypto.randomUUID().replaceAll("-", "")}`;
const admin = new Client({ connectionString: template.replace(/template$/, "postgres") });
await admin.connect();
await admin.query(`create database ${name} template "template"`);
await admin.end();

process.env.DATABASE_URL = template.replace(/template$/, name);
process.env.AUTH_SECRET = "test-only";
process.env.INITIAL_ADMIN_EMAIL = "First.Admin@example.com";
process.env.GITHUB_WEBHOOK_SECRET = "test-webhook-secret";
process.env.LOCAL_UPLOADS_DIR = path.relative(process.cwd(), mkdtempSync(path.join(tmpdir(), "async-uploads-")));

afterAll(async () => {
  const { pool } = await import("@/server/db");
  await pool.end();
});
