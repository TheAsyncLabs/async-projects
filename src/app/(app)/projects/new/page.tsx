import type { Metadata } from "next";
import { NewProjectForm } from "@/components/forms";
import { requireAdminPage } from "@/server/session";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage() {
  await requireAdminPage();
  return (
    <div className="mx-auto max-w-lg space-y-6 px-4 py-6 md:py-10">
      <h1 className="text-xl font-semibold">New project</h1>
      <NewProjectForm />
    </div>
  );
}
