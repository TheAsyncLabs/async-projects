import { and, asc, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { ROLES, type Role } from "@/lib/constants";
import { db, type DbOrTx, type Tx } from "../db";
import { initialAdminEmail } from "../env";
import { AppError, notFound } from "../errors";
import { accounts, invites, projectMembers, sessions, users, verificationTokens } from "../schema";
import { type Actor, canSee, readableProject, requireActor, requireAdmin } from "./access";

const INVITE_DAYS = 14;
const emailSchema = z.email("Enter a valid email address.").max(254);

export const normalizeEmail = (email: string) => email.normalize("NFKC").trim().toLowerCase();

const pendingInvite = (email: string) => and(eq(invites.email, email), gt(invites.expiresAt, new Date()));

/** The role a new person would join with, or null if they were not invited. */
async function admission(tx: DbOrTx, email: string): Promise<Role | null> {
  const invite = await tx.query.invites.findFirst({ where: pendingInvite(email) });
  if (invite) return invite.role;
  // The configured address opens an empty workspace, and only an empty one.
  if (email === initialAdminEmail()) {
    const [{ total }] = await tx.select({ total: count() }).from(users);
    if (total === 0) return "admin";
  }
  return null;
}

/** May this address sign in at all? */
export async function canSignIn(rawEmail: string | null | undefined): Promise<boolean> {
  if (!rawEmail) return false;
  const email = normalizeEmail(rawEmail);
  const user = await db.query.users.findFirst({ where: eq(users.email, email) });
  if (user) return user.deactivatedAt === null;
  return (await admission(db, email)) !== null;
}

/** GitHub accounts can hold several verified addresses. Use the one that is allowed in. */
export async function pickAllowedEmail(verifiedEmails: string[]): Promise<string | null> {
  for (const email of verifiedEmails) if (await canSignIn(email)) return normalizeEmail(email);
  return null;
}

export const toHandle = (value: string) =>
  value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30) || "member";

async function freeHandle(tx: Tx, base: string) {
  for (let i = 1; ; i++) {
    const handle = i === 1 ? base : `${base}-${i}`;
    if (!(await tx.query.users.findFirst({ where: eq(users.handle, handle) }))) return handle;
  }
}

/** Creates the account for an invited person and uses up the invite, together. */
export async function admitUser(input: {
  email: string;
  name?: string | null;
  image?: string | null;
  emailVerified?: Date | null;
}) {
  const email = normalizeEmail(input.email);
  return db.transaction(async (tx) => {
    // One at a time: keeps "first admin" and handles unique under simultaneous sign-ins.
    await tx.execute(sql`select pg_advisory_xact_lock(727275)`);
    const role = await admission(tx, email);
    if (!role) throw new AppError("This address has not been invited.", 403);
    const localPart = email.split("@")[0];
    const [user] = await tx
      .insert(users)
      .values({
        email,
        role,
        name: input.name?.trim().slice(0, 80) || localPart,
        image: input.image ?? null,
        emailVerified: input.emailVerified ?? null,
        handle: await freeHandle(tx, toHandle(input.name || localPart)),
      })
      .returning();
    await tx.delete(invites).where(eq(invites.email, email));
    return user;
  });
}

// ---------------------------------------------------------------- reading

/** The people who can be assigned or mentioned in a project: the ones who can see it. */
export async function listProjectPeople(actor: Actor, projectId: string) {
  requireActor(actor);
  const project = await readableProject(db, actor, projectId);
  return db
    .select({ id: users.id, name: users.name, handle: users.handle, image: users.image })
    .from(users)
    .where(canSee(project))
    .orderBy(asc(users.name));
}

export async function listMembers(actor: Actor) {
  requireAdmin(actor);
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      handle: users.handle,
      image: users.image,
      role: users.role,
    })
    .from(users)
    .where(isNull(users.deactivatedAt))
    .orderBy(asc(users.name));
}

export async function listInvites(actor: Actor) {
  requireAdmin(actor);
  return db.select().from(invites).orderBy(desc(invites.createdAt));
}

// --------------------------------------------------------------- managing

export async function inviteMember(actor: Actor, input: { email: string; role: Role }) {
  requireAdmin(actor);
  const email = emailSchema.parse(normalizeEmail(input.email));
  const role = z.enum(ROLES).parse(input.role);
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  return db.transaction(async (tx) => {
    const existing = await tx.query.users.findFirst({ where: eq(users.email, email) });
    if (existing && !existing.deactivatedAt) throw new AppError("That person is already a member.", 409);
    if (existing) {
      // Someone who left and is invited back keeps their account and history.
      await tx.update(users).set({ deactivatedAt: null, role }).where(eq(users.id, existing.id));
      return { email, restored: true };
    }
    await tx
      .insert(invites)
      .values({ email, role, invitedById: actor.id, expiresAt })
      .onConflictDoUpdate({ target: invites.email, set: { role, expiresAt, invitedById: actor.id } });
    return { email, restored: false };
  });
}

export async function revokeInvite(actor: Actor, email: string) {
  requireAdmin(actor);
  await db.transaction(async (tx) => {
    await tx.delete(invites).where(eq(invites.email, normalizeEmail(email)));
    await tx.delete(verificationTokens).where(eq(verificationTokens.identifier, normalizeEmail(email)));
  });
}

/** Locks the admins, so two admins cannot remove each other at the same moment. */
async function assertAnotherAdmin(tx: Tx, userId: string) {
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "admin"), isNull(users.deactivatedAt)))
    .orderBy(asc(users.id))
    .for("update");
  if (admins.length === 1 && admins[0].id === userId) throw new AppError("The workspace needs at least one admin.", 409);
}

export async function changeRole(actor: Actor, userId: string, role: Role) {
  requireAdmin(actor);
  const next = z.enum(ROLES).parse(role);
  await db.transaction(async (tx) => {
    if (next !== "admin") await assertAnotherAdmin(tx, userId);
    const updated = await tx
      .update(users)
      .set({ role: next })
      .where(and(eq(users.id, userId), isNull(users.deactivatedAt)))
      .returning({ id: users.id });
    if (!updated.length) throw notFound("Member");
  });
}

export async function removeMember(actor: Actor, userId: string) {
  requireAdmin(actor);
  await db.transaction(async (tx) => {
    await assertAnotherAdmin(tx, userId);
    const [user] = await tx
      .update(users)
      .set({ deactivatedAt: new Date() })
      .where(and(eq(users.id, userId), isNull(users.deactivatedAt)))
      .returning({ email: users.email });
    if (!user) throw notFound("Member");
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    // Someone invited back later has to be given access to private projects again.
    await tx.delete(projectMembers).where(eq(projectMembers.userId, userId));
    await tx.delete(accounts).where(eq(accounts.userId, userId));
    await tx.delete(verificationTokens).where(eq(verificationTokens.identifier, user.email));
  });
}

const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use letters, numbers and single dashes.")
    .max(30),
});

export async function updateProfile(actor: Actor, input: { name: string; handle: string }) {
  requireActor(actor);
  const values = profileSchema.parse(input);
  const taken = await db.query.users.findFirst({ where: eq(users.handle, values.handle) });
  if (taken && taken.id !== actor.id) throw new AppError(`@${values.handle} is taken.`, 409);
  await db.update(users).set(values).where(eq(users.id, actor.id));
}
