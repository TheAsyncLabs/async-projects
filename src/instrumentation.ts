export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { missingProductionEnv } = await import("./server/env");
  const missing = missingProductionEnv();
  if (missing.length) console.error(`Missing environment variables: ${missing.join(", ")}. See .env.example.`);
}
