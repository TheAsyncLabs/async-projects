import type { Metadata } from "next";
import { ProfileForm } from "@/components/forms";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Your profile" };

export default async function ProfilePage() {
  const user = await requireUser();
  return (
    <div className="mx-auto max-w-lg space-y-6 px-4 py-6 md:py-10">
      <div>
        <h1 className="text-xl font-semibold">Your profile</h1>
        <p className="mt-1 text-sm text-muted">Signed in as {user.email}</p>
      </div>
      <ProfileForm name={user.name} handle={user.handle} />
    </div>
  );
}
