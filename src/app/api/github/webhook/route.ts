import type { NextRequest } from "next/server";
import { ZodError } from "zod";
import { handleDelivery, verifySignature } from "@/server/github/webhook";

export async function POST(request: NextRequest) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "GitHub is not set up." }, { status: 503 });

  const body = await request.text();
  if (!verifySignature(secret, body, request.headers.get("x-hub-signature-256")))
    return Response.json({ error: "Invalid signature." }, { status: 401 });

  const deliveryId = request.headers.get("x-github-delivery");
  const event = request.headers.get("x-github-event");
  if (!deliveryId || !event) return Response.json({ error: "Missing GitHub headers." }, { status: 400 });

  try {
    return Response.json({ result: await handleDelivery({ deliveryId, event, payload: JSON.parse(body) }) });
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError)
      return Response.json({ error: "Unexpected payload." }, { status: 400 });
    console.error("GitHub webhook failed:", error);
    return Response.json({ error: "Could not process this delivery." }, { status: 500 });
  }
}
