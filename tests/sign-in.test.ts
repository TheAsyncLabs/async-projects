import { expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { adapter } from "@/server/auth";
import { db } from "@/server/db";
import { invites, users } from "@/server/schema";
import { admitUser, canSignIn, inviteMember, pickAllowedEmail, removeMember, revokeInvite } from "@/server/services/people";

const createUser = (email: string) => adapter.createUser!({ id: "x", email, emailVerified: new Date() });

test("invites decide who gets in, from the first admin onwards", async () => {
  // An empty workspace opens for the configured admin only.
  expect(await canSignIn("stranger@example.com")).toBe(false);
  await expect(createUser("stranger@example.com")).rejects.toThrow("not been invited");
  expect(await canSignIn("first.admin@example.com")).toBe(true);
  await createUser("first.admin@example.com");
  const admin = (await db.query.users.findFirst({ where: eq(users.email, "first.admin@example.com") }))!;
  expect(admin).toMatchObject({ role: "admin", handle: "first-admin" });

  // An invite admits exactly that address, with the chosen role, once.
  await inviteMember(admin, { email: " New.Person@Example.com ", role: "member" });
  expect(await canSignIn("new.person@example.com")).toBe(true);
  expect(await canSignIn("new.person@example.org")).toBe(false);
  expect(await pickAllowedEmail(["private@example.net", "new.person@example.com"])).toBe("new.person@example.com");
  expect(await pickAllowedEmail(["private@example.net"])).toBeNull();
  const member = await admitUser({ email: "new.person@example.com" });
  expect(member.role).toBe("member");
  expect(await db.select().from(invites)).toHaveLength(0);

  // Removing someone ends their sessions and keeps them out until invited again.
  const expires = new Date(Date.now() + 60_000);
  await adapter.createSession!({ sessionToken: "token", userId: member.id, expires });
  expect(await adapter.getSessionAndUser!("token")).not.toBeNull();
  await removeMember(admin, member.id);
  expect(await adapter.getSessionAndUser!("token")).toBeNull();
  await adapter.createSession!({ sessionToken: "late", userId: member.id, expires });
  expect(await adapter.getSessionAndUser!("late")).toBeNull();
  expect(await canSignIn("new.person@example.com")).toBe(false);
  await inviteMember(admin, { email: "new.person@example.com", role: "member" });
  expect(await canSignIn("new.person@example.com")).toBe(true);
});

test("revoked and expired invites do not work, and the first-admin setting cannot be reused", async () => {
  const admin = (await db.query.users.findFirst({ where: eq(users.role, "admin") }))!;
  await inviteMember(admin, { email: "gone@example.com", role: "admin" });
  await revokeInvite(admin, "gone@example.com");
  expect(await canSignIn("gone@example.com")).toBe(false);
  await inviteMember(admin, { email: "late@example.com", role: "member" });
  await db.update(invites).set({ expiresAt: new Date(0) }).where(eq(invites.email, "late@example.com"));
  expect(await canSignIn("late@example.com")).toBe(false);
  await db.update(users).set({ email: "renamed@example.com" }).where(eq(users.id, admin.id));
  expect(await canSignIn("first.admin@example.com")).toBe(false);
});
