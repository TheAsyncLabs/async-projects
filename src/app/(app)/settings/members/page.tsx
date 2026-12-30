import type { Metadata } from "next";
import { Avatar } from "@/components/bits";
import { InviteForm, MemberControls, RevokeInvite } from "@/components/forms";
import { listInvites, listMembers } from "@/server/services/people";
import { requireAdminPage } from "@/server/session";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage() {
  const user = await requireAdminPage();
  const [members, invites] = await Promise.all([listMembers(user), listInvites(user)]);
  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 md:px-8 md:py-10">
      <section className="space-y-3">
        <h1 className="text-xl font-semibold">Members</h1>
        <p className="text-sm text-muted">Only people you invite can sign in. Members work on every project; admins also manage people and project settings.</p>
        <InviteForm />
      </section>
      {invites.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">Waiting to join</h2>
          <ul className="divide-y rounded-xl border bg-raised">
            {invites.map((invite) => (
              <li key={invite.email} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{invite.email}</span>
                <span className="text-muted">
                  {invite.role === "admin" ? "Admin" : "Member"}
                  {invite.expiresAt < new Date() && ", expired"}
                </span>
                <RevokeInvite email={invite.email} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul className="divide-y rounded-xl border bg-raised">
        {members.map((member) => (
          <li key={member.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            <Avatar person={member} size={32} />
            <div className="min-w-0 flex-1 basis-48">
              <p className="truncate text-sm font-medium">
                {member.name}
                {member.id === user.id && <span className="font-normal text-muted"> (you)</span>}
              </p>
              <p className="truncate text-sm text-muted">{member.email}</p>
            </div>
            <MemberControls userId={member.id} name={member.name ?? member.handle} role={member.role} isYou={member.id === user.id} />
          </li>
        ))}
      </ul>
    </div>
  );
}
