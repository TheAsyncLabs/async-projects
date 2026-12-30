import nextEnv from "@next/env";
import { runMigrations } from "./run-migrations";

nextEnv.loadEnvConfig(process.cwd());
// A preview may share the production database, and must not change it before the work is merged.
if (process.env.VERCEL_ENV === "preview" && process.env.MIGRATE_PREVIEWS !== "true") {
  console.log("Preview build: leaving the database as it is.");
  process.exit(0);
}
// Migrations hold a session lock, so they need Neon's direct (unpooled) address.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set, so there is no database to migrate. See .env.example.");
  process.exit(1);
}
await runMigrations(url);
console.log("Database is up to date.");
