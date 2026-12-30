import path from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          include: ["tests/*.test.{ts,tsx}"],
          globalSetup: "tests/global-setup.ts",
          setupFiles: "tests/setup.ts",
          server: { deps: { inline: ["next-auth"] } },
          hookTimeout: 30_000,
        },
      },
      {
        // Runs the production build. Use `npm run test:http`, which builds first.
        resolve: { alias },
        test: {
          name: "http",
          include: ["tests/http/*.test.ts"],
          globalSetup: "tests/global-setup.ts",
          setupFiles: "tests/setup.ts",
          server: { deps: { inline: ["next-auth"] } },
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
