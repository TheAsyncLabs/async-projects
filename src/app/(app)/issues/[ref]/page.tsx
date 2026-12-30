import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { Avatar, SubIssueCount, TypeIcon } from "@/components/bits";
import { Attachments, DeleteIssue, IssueBody, IssueSettings, NewComment, OwnComment, ParentIssue } from "@/components/issue-parts";
import { IssueRows } from "@/components/issue-rows";
import { Markdown } from "@/components/markdown";
import { NewIssueButton } from "@/components/new-issue";
import { timeAgo } from "@/lib/format";
import { getIssue } from "@/server/services/issues";
import { listProjectPeople } from "@/server/services/people";
import { listLabels, listProjects } from "@/server/services/projects";
import { orNotFound, requireUser } from "@/server/session";

type Props = { params: Promise<{ ref: string }> };
const loadIssue = cache(async (ref: string) => orNotFound(getIssue(await requireUser(), ref)));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const issue = await loadIssue((await params).ref);
  return { title: `${issue.ref} ${issue.title}` };
}

type Pull = Awaited<ReturnType<typeof getIssue>>["pullRequests"][number];
function pullState(pull: Pull) {
  if (pull.mergedAt) return { label: "Merged", Icon: GitMerge, color: "text-[#8b5cf6]" };
  if (pull.state === "closed") return { label: "Closed", Icon: GitPullRequestClosed, color: "text-danger" };
  if (pull.draft) return { label: "Draft", Icon: GitPullRequestDraft, color: "text-muted" };
  return { label: "Open", Icon: GitPullRequest, color: "text-good" };
}

export default async function IssuePage({ params }: Props) {
  const user = await requireUser();
  const issue = await loadIssue((await params).ref);
  const { project } = issue;
  const [people, labels, projects] = await Promise.all([
    listProjectPeople(user, project.id),
    listLabels(user, project.id),
    listProjects(user, { archived: true }),
  ]);
  const readOnly = Boolean(project.archivedAt);
  const isAdmin = user.role === "admin";
  const references = { handles: people.map((person) => person.handle), projectKeys: projects.map((p) => p.key) };
  const labelOptions = labels.map(({ id, name, color }) => ({ id, name, color }));
  // Someone who left, or lost access, stays visible as the assignee until the issue is reassigned.
  const formerAssignee =
    issue.assigneeId && !people.some((person) => person.id === issue.assigneeId)
      ? { id: issue.assigneeId, name: "Previous assignee", handle: "", image: null }
      : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 md:px-8 md:py-8">
      <div className="mb-3 flex items-center gap-2 text-sm text-muted">
        <Link href={`/p/${project.key}`} className="truncate hover:text-ink hover:underline">
          {project.name}
        </Link>
        <span>/</span>
        {issue.parent && (
          <>
            <Link href={`/issues/${issue.parent.ref}`} title={issue.parent.title} className="shrink-0 font-mono hover:text-ink hover:underline">
              {issue.parent.ref}
            </Link>
            <span>/</span>
          </>
        )}
        <TypeIcon type={issue.type} />
        <span className="shrink-0 font-mono">{issue.ref}</span>
      </div>
      {readOnly && (
        <p className="mb-4 rounded-lg border bg-surface px-3 py-2 text-sm text-muted">This project is archived and read-only.</p>
      )}
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <IssueBody issueId={issue.id} title={issue.title} description={issue.description} readOnly={readOnly}>
          <Markdown {...references}>{issue.description}</Markdown>
        </IssueBody>

        <aside aria-label="Issue settings" className="space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <IssueSettings
            issueId={issue.id}
            projectId={project.id}
            people={people}
            labels={labelOptions}
            disabled={readOnly}
            formerAssignee={formerAssignee}
            values={{
              type: issue.type,
              status: issue.status,
              priority: issue.priority,
              assigneeId: issue.assigneeId,
              labelIds: issue.labelIds,
            }}
          />
          <ParentIssue issueId={issue.id} projectKey={project.key} parent={issue.parent} readOnly={readOnly} />
          {issue.pullRequests.length > 0 && (
            <section>
              <h2 className="mb-1.5 text-xs font-medium text-muted">Pull requests</h2>
              <ul className="divide-y rounded-lg border">
                {issue.pullRequests.map((pull) => {
                  const { label, Icon, color } = pullState(pull);
                  return (
                    <li key={pull.id}>
                      <a href={pull.url} target="_blank" rel="noopener noreferrer" className="flex gap-2 px-3 py-2 text-sm hover:bg-hover">
                        <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden />
                        <span className="min-w-0">
                          <span className="block wrap-anywhere">{pull.title}</span>
                          <span className="text-xs text-muted">
                            #{pull.number} · {label} · {pull.author}
                          </span>
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <p className="text-xs text-muted">
            Filed by {issue.creator?.name ?? "a former member"} {timeAgo(issue.createdAt)}. Updated {timeAgo(issue.updatedAt)}.
          </p>
          {!readOnly && (isAdmin || issue.creatorId === user.id) && <DeleteIssue issueId={issue.id} issueRef={issue.ref} subIssues={issue.subIssues.length} />}
        </aside>

        <div className="min-w-0 space-y-8">
          {(!readOnly || issue.subIssues.length > 0) && (
            <section aria-labelledby="sub-issues" className="space-y-2">
              <div className="flex min-h-9 items-center justify-between">
                <h2 id="sub-issues" className="flex items-center gap-2 text-sm font-medium">
                  Sub-issues
                  <SubIssueCount done={issue.subIssues.filter((child) => child.status === "done").length} total={issue.subIssues.length} />
                </h2>
                {!readOnly && (
                  <NewIssueButton projectId={project.id} people={people} labels={labelOptions} parent={{ id: issue.id, ref: issue.ref }} />
                )}
              </div>
              {issue.subIssues.length > 0 && <IssueRows issues={issue.subIssues} nested />}
            </section>
          )}
          <Attachments
            issueId={issue.id}
            readOnly={readOnly}
            files={issue.attachments.map(({ uploaderId, ...file }) => ({ ...file, canDelete: isAdmin || uploaderId === user.id }))}
          />
          <section aria-labelledby="comments" className="space-y-5">
            <h2 id="comments" className="text-sm font-medium">
              Comments
            </h2>
            {issue.comments.map((comment) => {
              const body = <Markdown {...references}>{comment.body}</Markdown>;
              return (
                <article key={comment.id} id={`comment-${comment.id}`} className="flex scroll-mt-20 gap-3 target:rounded-lg target:bg-surface">
                  <Avatar person={comment.author} size={28} />
                  <div className="min-w-0 flex-1">
                    <p className="mb-1 text-sm">
                      <span className="font-medium">{comment.author?.name ?? "Former member"}</span>{" "}
                      <span className="text-muted">
                        {timeAgo(comment.createdAt)}
                        {comment.editedAt && " · edited"}
                      </span>
                    </p>
                    {comment.author?.id === user.id && !readOnly ? (
                      <OwnComment commentId={comment.id} body={comment.body} people={people}>
                        {body}
                      </OwnComment>
                    ) : (
                      body
                    )}
                  </div>
                </article>
              );
            })}
            {!readOnly && <NewComment issueId={issue.id} people={people.filter((person) => person.id !== user.id)} />}
          </section>
        </div>
      </div>
    </div>
  );
}
