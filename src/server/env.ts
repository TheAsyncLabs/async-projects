/** Local shortcuts (printed sign-in links, files on disk) exist only outside production. */
export const isProduction = process.env.NODE_ENV === "production";

export const LOCAL_DATABASE_URL = "postgres://postgres:postgres@127.0.0.1:54329/async_projects";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

export function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  // Not thrown here: `next build` imports this file without needing a database.
  return isProduction ? "postgres://DATABASE_URL-is-not-set.invalid/db" : LOCAL_DATABASE_URL;
}

/**
 * The public address, used in every link we email. It never comes from the
 * request's Host header, which the sender of a request controls.
 */
export function appUrl(): string {
  const explicit = process.env.APP_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  if (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (isProduction) throw new Error("APP_URL is not set. See .env.example.");
  return `http://localhost:${process.env.PORT ?? 3000}`;
}

export function initialAdminEmail(): string | null {
  return process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase() || null;
}

/** Email is optional in production. Locally it is always on, because messages go to the log. */
export const isEmailEnabled = () => !isProduction || Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export const isGitHubSignInEnabled = () => Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET);

/** Names of settings a production deployment cannot work without. */
export function missingProductionEnv(): string[] {
  const missing = ["DATABASE_URL", "AUTH_SECRET", "INITIAL_ADMIN_EMAIL"].filter((name) => !process.env[name]);
  if (!isGitHubSignInEnabled() && !isEmailEnabled())
    missing.push("AUTH_GITHUB_ID and AUTH_GITHUB_SECRET (or RESEND_API_KEY and EMAIL_FROM)");
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) missing.push("BLOB_READ_WRITE_TOKEN");
  return missing;
}
