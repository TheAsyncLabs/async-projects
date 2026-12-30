import type { Metadata } from "next";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { safePath } from "@/lib/format";
import { signIn } from "@/server/auth";
import { isEmailEnabled, isGitHubSignInEnabled } from "@/server/env";
import { currentUser } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  AccessDenied: "That account has not been invited. Ask an admin to invite an email address you have verified with it.",
  Verification: "That link has expired or was already used. Ask for a new one below.",
  OAuthAccountNotLinked: "That GitHub account belongs to someone else here.",
};

async function start(provider: "email" | "github", form: FormData) {
  "use server";
  const redirectTo = safePath(form.get("next"));
  try {
    await signIn(provider, provider === "email" ? { email: String(form.get("email") ?? ""), redirectTo } : { redirectTo });
  } catch (error) {
    // Successful sign-ins also "throw", to redirect. Only handle real failures.
    if (error instanceof AuthError) redirect(`/sign-in?error=${error.type}`);
    throw error;
  }
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const next = safePath(query.next);
  if (await currentUser()) redirect(next);
  const [byEmail, byGitHub] = [isEmailEnabled(), isGitHubSignInEnabled()];
  const error = typeof query.error === "string" ? (ERRORS[query.error] ?? "Could not sign you in. Try again.") : null;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {byGitHub && (
        <form action={start.bind(null, "github")}>
          <input type="hidden" name="next" value={next} />
          <button className="btn btn-quiet h-11 w-full">
            <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
              <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.77-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" />
            </svg>
            Continue with GitHub
          </button>
        </form>
      )}
      {byGitHub && byEmail && <p className="text-center text-sm text-muted">or</p>}
      {byEmail && (
        <form action={start.bind(null, "email")} className="space-y-3">
          <input type="hidden" name="next" value={next} />
          <label className="label" htmlFor="email">
            Email address
          </label>
          <input id="email" name="email" type="email" required autoComplete="email" className="field h-11!" />
          <button className="btn btn-primary h-11 w-full">Email me a sign-in link</button>
        </form>
      )}
      {!byGitHub && !byEmail && <p className="text-[15px]">Sign-in is not set up yet. An admin needs to finish the setup.</p>}
      <p className="text-sm text-muted">This workspace is invite only.</p>
    </div>
  );
}
