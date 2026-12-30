import { Lock } from "lucide-react";
import Link from "next/link";
import { Empty } from "@/components/bits";
import { IssueRows } from "@/components/issue-rows";
import { listAssignedToMe } from "@/server/services/issues";
import { listProjects } from "@/server/services/projects";
import { requireUser } from "@/server/session";

export default async function HomePage() {
  const user = await requireUser();
  const [mine, projects] = await Promise.all([
    listAssignedToMe(user),
    listProjects(user, { archived: user.role === "admin" }),
  ]);
  const active = projects.filter((project) => !project.archivedAt);
  const archived = projects.filter((project) => project.archivedAt);
  return (
    <div className="mx-auto max-w-4xl space-y-10 px-4 py-6 md:px-8 md:py-10">
      <section className="space-y-3">
        <h1 className="text-xl font-semibold">Assigned to you</h1>
        {mine.length ? (
          <IssueRows issues={mine} />
        ) : (
          <Empty title="Nothing assigned to you">Open issues that someone assigns to you show up here.</Empty>
        )}
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Projects</h2>
          {user.role === "admin" && (
            <Link href="/projects/new" className="btn btn-quiet">
              New project
            </Link>
          )}
        </div>
        {active.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {active.map((project) => (
              <li key={project.id}>
                <Link href={`/p/${project.key}`} className="block h-full rounded-xl border bg-raised p-4 shadow-card hover:border-muted/50">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium">
                      <span className="truncate">{project.name}</span>
                      {project.private && <Lock className="size-3.5 shrink-0 text-muted" aria-label="Private" role="img" />}
                    </span>
                    <span className="font-mono text-xs text-muted">{project.key}</span>
                  </span>
                  {project.description && <span className="mt-1 line-clamp-2 block text-sm text-muted">{project.description}</span>}
                  <span className="mt-3 block text-sm text-muted">{project.openIssues} open</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No projects yet">
            {user.role === "admin" ? "Create the first one to start filing issues." : "An admin can create the first one."}
          </Empty>
        )}
        {archived.length > 0 && (
          <p className="text-sm text-muted">
            Archived:{" "}
            {archived.map((project, index) => (
              <span key={project.id}>
                {index > 0 && ", "}
                <Link href={`/p/${project.key}`} className="underline">
                  {project.name}
                </Link>
              </span>
            ))}
          </p>
        )}
      </section>
    </div>
  );
}
