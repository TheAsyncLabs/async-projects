import "server-only";
import { notFound as nextNotFound, redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";
import { AppError } from "./errors";

/** The signed-in member, or null. Read from the database once per request. */
export const currentUser = cache(async () => (await auth())?.user ?? null);

/** For pages: sends anyone who is not signed in to the sign-in page. */
export async function requireUser() {
  return (await currentUser()) ?? redirect("/sign-in");
}

export async function requireAdminPage() {
  const user = await requireUser();
  if (user.role !== "admin") nextNotFound();
  return user;
}

/** For pages: turns a "not found" from a service into the 404 page. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof AppError && error.status === 404) nextNotFound();
    throw error;
  }
}
