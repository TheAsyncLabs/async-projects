import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { and, count, eq, gt } from "drizzle-orm";
import NextAuth, { type NextAuthConfig } from "next-auth";
import type { Adapter, AdapterUser } from "next-auth/adapters";
import type { EmailConfig } from "next-auth/providers";
import GitHub from "next-auth/providers/github";
import type { Role } from "@/lib/constants";
import { db } from "./db";
import { appUrl } from "./env";
import { sendMail } from "./mail";
import { accounts, sessions, users, verificationTokens } from "./schema";
import { admitUser, canSignIn, pickAllowedEmail } from "./services/people";

declare module "next-auth" {
  interface Session {
    user: { id: string; name: string; email: string; image: string | null; handle: string; role: Role };
  }
}

/** Exactly where Auth.js goes after sending a link, so both outcomes look the same. */
const LINK_SENT = "/api/auth/verify-request?provider=email&type=email";
const LINK_MINUTES = 15;

const base = DrizzleAdapter(db, {
  usersTable: users,
  accountsTable: accounts,
  sessionsTable: sessions,
  verificationTokensTable: verificationTokens,
}) as Required<Adapter>;

export const adapter: Adapter = {
  ...base,
  /** The only place an account is created. It fails unless the address was invited. */
  createUser: async (user) => (await admitUser(user)) as AdapterUser,
  /** Checked on every request, so removing someone takes effect immediately. */
  async getSessionAndUser(token) {
    const found = await base.getSessionAndUser(token);
    if (!found || (found.user as unknown as typeof users.$inferSelect).deactivatedAt) return null;
    return found;
  },
};

/** At most 3 links per address every 10 minutes, so nobody can flood an inbox. */
async function tooManyLinks(email: string) {
  const [{ total }] = await db
    .select({ total: count() })
    .from(verificationTokens)
    .where(
      and(
        eq(verificationTokens.identifier, email),
        gt(verificationTokens.expires, new Date(Date.now() + (LINK_MINUTES - 10) * 60_000)),
      ),
    );
  return total >= 3;
}

const emailLink: EmailConfig = {
  id: "email",
  type: "email",
  name: "Email",
  maxAge: LINK_MINUTES * 60,
  options: {},
  async sendVerificationRequest({ identifier, url }) {
    // The link opens a page with a button. Mail scanners that follow links would
    // otherwise use up the one-time token before the person clicks it.
    const confirm = new URL("/sign-in/confirm", appUrl());
    confirm.search = new URL(url).search;
    await sendMail({
      to: identifier,
      subject: "Your sign-in link for Async Projects",
      lines: [
        `Use this link to sign in. It works once, for ${LINK_MINUTES} minutes.`,
        "If you did not ask for it, you can ignore this email.",
      ],
      action: { label: "Sign in", url: confirm.href },
    });
  },
};

const github = GitHub({
  // Safe because only addresses GitHub has verified are used (see userinfo below).
  allowDangerousEmailAccountLinking: true,
  userinfo: {
    url: "https://api.github.com/user",
    async request({ tokens }: { tokens: { access_token?: string } }) {
      const headers = { Authorization: `Bearer ${tokens.access_token}`, "User-Agent": "async-projects" };
      const load = async (path: string) => {
        const response = await fetch(`https://api.github.com${path}`, { headers });
        if (!response.ok) throw new Error(`GitHub ${path} returned ${response.status}`);
        return response.json();
      };
      const [profile, emails] = await Promise.all([load("/user"), load("/user/emails")]);
      const verified = (emails as { email: string; primary: boolean; verified: boolean }[])
        .filter((entry) => entry.verified)
        .sort((a, b) => Number(b.primary) - Number(a.primary))
        .map((entry) => entry.email);
      // The public profile address is not proof of ownership, so it is never used.
      return { ...profile, email: await pickAllowedEmail(verified) };
    },
  },
  // Only the link to the GitHub account is stored, never its tokens.
  account: () => ({}),
});

export const isGitHubSignInEnabled = () => Boolean(process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET);

export const { handlers, auth, signIn, signOut } = NextAuth(
  (): NextAuthConfig => ({
    adapter,
    trustHost: true,
    session: { strategy: "database", maxAge: 30 * 86_400, updateAge: 86_400 },
    pages: { signIn: "/sign-in", error: "/sign-in", verifyRequest: "/sign-in/check-email" },
    providers: isGitHubSignInEnabled() ? [emailLink, github] : [emailLink],
    callbacks: {
      async signIn({ user, email }) {
        const allowed = await canSignIn(user.email);
        if (email?.verificationRequest) {
          // Same answer whether or not the address was invited, so nobody can probe for members.
          return allowed && !(await tooManyLinks(user.email!)) ? true : LINK_SENT;
        }
        return allowed;
      },
      session({ session, user }) {
        const { id, name, email, image, handle, role } = user as unknown as typeof users.$inferSelect;
        return { expires: session.expires, user: { id, name: name ?? handle, email, image, handle, role } };
      },
    },
  }),
);
