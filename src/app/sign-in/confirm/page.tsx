import type { Metadata } from "next";
import Link from "next/link";
import { safePath } from "@/lib/format";

export const metadata: Metadata = { title: "Confirm sign-in", referrer: "no-referrer" };

/** Email links open here. The token is only used when a person presses the button. */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token, email, callbackUrl } = await searchParams;
  if (typeof token !== "string" || typeof email !== "string")
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">This link is incomplete</h1>
        <Link href="/sign-in" className="text-sm text-accent-text underline">
          Ask for a new link
        </Link>
      </div>
    );
  let next = "/";
  try {
    if (typeof callbackUrl === "string") {
      const url = new URL(callbackUrl, "http://app.invalid");
      next = safePath(url.pathname + url.search);
    }
  } catch {}
  return (
    <form action="/api/auth/callback/email" method="get" className="space-y-4">
      <h1 className="text-2xl font-semibold">Finish signing in</h1>
      <p className="text-[15px]">
        You are signing in as <strong className="wrap-anywhere">{email}</strong>.
      </p>
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="callbackUrl" value={next} />
      <button className="btn btn-primary h-11 w-full" autoFocus>
        Sign in
      </button>
    </form>
  );
}
