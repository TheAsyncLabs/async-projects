import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { startPostgres } from "../scripts/local-postgres";
import { runMigrations } from "../scripts/run-migrations";

declare module "vitest" {
  interface ProvidedContext {
    postgresUrl: string;
  }
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const server = createServer().on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

/** A throwaway Postgres for this run. It never touches the development database. */
export default async function setup(project: TestProject) {
  const dir = await mkdtemp(path.join(tmpdir(), "async-projects-test-"));
  const postgres = await startPostgres({ dir: `${dir}/data`, port: await freePort(), database: "template", persistent: true });
  await runMigrations(postgres.url);
  project.provide("postgresUrl", postgres.url);
  return async () => {
    await postgres.stop();
    await rm(dir, { recursive: true, force: true });
  };
}
