import { ZodError } from "zod";
import { auth } from "./auth";
import { AppError } from "./errors";
import type { Actor } from "./services/access";

export function publicMessage(error: unknown): { message: string; status: number } {
  if (error instanceof AppError) return { message: error.message, status: error.status };
  if (error instanceof ZodError) return { message: error.issues[0]?.message ?? "Check your input.", status: 400 };
  console.error(error);
  return { message: "Something went wrong. Try again.", status: 500 };
}

/** Runs a route handler for a signed-in member, turning known errors into clean responses. */
export async function asMember(run: (actor: Actor) => Promise<Response>): Promise<Response> {
  try {
    const user = (await auth())?.user;
    if (!user) throw new AppError("Sign in to continue.", 401);
    return await run(user);
  } catch (error) {
    const { message, status } = publicMessage(error);
    return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
