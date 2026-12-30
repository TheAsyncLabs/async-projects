import type { Metadata } from "next";
import Link from "next/link";
import { isProduction } from "@/server/env";

export const metadata: Metadata = { title: "Check your email" };

export default function CheckEmailPage() {
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-semibold">Check your email</h1>
      <p className="text-[15px]">If that address has been invited, a sign-in link is on its way. It works once, for 15 minutes.</p>
      {!isProduction && !process.env.RESEND_API_KEY && (
        <p className="rounded-lg border bg-surface px-3 py-2 text-sm">Local development: the link is in the dev server log.</p>
      )}
      <Link href="/sign-in" className="inline-block text-sm text-accent-text underline">
        Use another address
      </Link>
    </div>
  );
}
