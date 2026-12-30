import type { Metadata } from "next";
import { ArchiveProject, LabelList, LinkRepoForm, ProjectAccess, ProjectForm, UnlinkRepo } from "@/components/forms";
import { ProjectHeader } from "@/components/project-header";
import { isGitHubAppConfigured } from "@/server/github/app";
import { getProject, getProjectAccess, listLabels } from "@/server/services/projects";
import { getRepoLink, listLinkableRepos } from "@/server/services/repo-links";
import { orNotFound, requireAdminPage } from "@/server/session";

export const metadata: Metadata = { title: "Project settings" };

export default async function SettingsPage({ params }: { params: Promise<{ key: string }> }) {
  const user = await requireAdminPage();
  const project = await orNotFound(getProject(user, (await params).key));
  const [labels, link, people] = await Promise.all([
    listLabels(user, project.id),
    getRepoLink(user, project.id),
    getProjectAccess(user, project.id),
  ]);
  const archived = Boolean(project.archivedAt);
  return (
    <div>
      <ProjectHeader actor={user} project={project} tab="settings" />
      <div className="max-w-xl space-y-10 px-4 pb-12 md:px-6">
        <ProjectForm projectId={project.id} name={project.name} description={project.description} />
        <section className="space-y-3">
          <h2 className="font-semibold">Who can see it</h2>
          <ProjectAccess projectId={project.id} isPrivate={project.private} people={people} />
        </section>
        <section className="space-y-3">
          <h2 className="font-semibold">GitHub</h2>
          {link ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
              <span className="truncate font-mono text-sm">{link.repoFullName}</span>
              <UnlinkRepo projectId={project.id} repo={link.repoFullName} />
            </div>
          ) : (
            <RepoPicker projectId={project.id} archived={archived} />
          )}
          <p className="text-sm text-muted">
            Optional. Pull requests that mention {project.key}-1 show up on that issue, and merging one that says “Fixes{" "}
            {project.key}-1” moves it to Done.
          </p>
        </section>
        <section className="space-y-3">
          <h2 className="font-semibold">Labels</h2>
          <LabelList labels={labels} />
        </section>
        <section className="space-y-3">
          <h2 className="font-semibold">{archived ? "Restore" : "Archive"}</h2>
          <ArchiveProject projectId={project.id} name={project.name} archived={archived} />
        </section>
      </div>
    </div>
  );

  async function RepoPicker({ projectId, archived }: { projectId: string; archived: boolean }) {
    if (archived) return <p className="text-sm">Restore the project to link a repository.</p>;
    if (!isGitHubAppConfigured()) return <p className="text-sm">The GitHub App is not set up on this server yet. The README explains how.</p>;
    const repos = await listLinkableRepos(user).catch((error) => {
      console.error("Could not list GitHub repositories:", error);
      return null;
    });
    if (!repos) return <p className="text-sm text-danger">GitHub did not answer. Reload to try again.</p>;
    if (!repos.length) return <p className="text-sm">The GitHub App is not installed on any repository yet.</p>;
    return <LinkRepoForm projectId={projectId} repos={repos.map(({ id, fullName }) => ({ id, fullName }))} />;
  }
}
