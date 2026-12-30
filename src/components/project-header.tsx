import clsx from "clsx";
import Link from "next/link";
import { listActivePeople } from "@/server/services/people";
import { listLabels } from "@/server/services/projects";
import type { Actor } from "@/server/services/access";
import { NewIssueButton } from "./new-issue";

export async function ProjectHeader({
  actor,
  project,
  tab,
}: {
  actor: Actor;
  project: { id: string; key: string; name: string; archivedAt: Date | null };
  tab: "board" | "list" | "settings";
}) {
  const [people, labels] = await Promise.all([listActivePeople(actor), listLabels(actor, project.id)]);
  const tabs = [
    { id: "board", label: "Board", href: `/p/${project.key}` },
    { id: "list", label: "List", href: `/p/${project.key}/list` },
    ...(actor.role === "admin" ? [{ id: "settings", label: "Settings", href: `/p/${project.key}/settings` }] : []),
  ];
  return (
    <header className="space-y-3 px-4 pt-5 pb-4 md:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="truncate text-xl font-semibold">{project.name}</h1>
        {!project.archivedAt && (
          <NewIssueButton
            projectId={project.id}
            people={people}
            labels={labels.map(({ id, name, color }) => ({ id, name, color }))}
          />
        )}
      </div>
      {project.archivedAt && (
        <p className="rounded-lg border bg-surface px-3 py-2 text-sm text-muted">This project is archived and read-only.</p>
      )}
      <nav aria-label="Project views" className="flex gap-5 border-b">
        {tabs.map(({ id, label, href }) => (
          <Link
            key={id}
            href={href}
            aria-current={id === tab ? "page" : undefined}
            className={clsx("-mb-px border-b-2 pb-2 text-sm font-medium", id === tab ? "border-accent" : "border-transparent text-muted hover:text-ink")}
          >
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
