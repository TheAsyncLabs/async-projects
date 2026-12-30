import type { Metadata } from "next";
import Link from "next/link";
import { Empty } from "@/components/bits";
import { Filters } from "@/components/filters";
import { IssueRows } from "@/components/issue-rows";
import { ProjectHeader } from "@/components/project-header";
import { listIssues } from "@/server/services/issues";
import { listProjectPeople } from "@/server/services/people";
import { getProject, listLabels } from "@/server/services/projects";
import { orNotFound, requireUser } from "@/server/session";

type Props = {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `${(await orNotFound(getProject(await requireUser(), (await params).key))).name} issues` };
}

const FILTERS = ["q", "status", "assignee", "type", "priority", "label"] as const;

export default async function ListPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const project = await orNotFound(getProject(user, (await params).key));
  const query = await searchParams;
  const values: Record<string, string> = {};
  for (const name of FILTERS) if (typeof query[name] === "string" && query[name]) values[name] = query[name];

  const [result, people, labels] = await Promise.all([
    listIssues(user, project.id, { ...values, page: Number(query.page) }),
    listProjectPeople(user, project.id),
    listLabels(user, project.id),
  ]);
  const path = `/p/${project.key}/list`;
  const pageLink = (page: number) => `${path}?${new URLSearchParams({ ...values, page: String(page) })}`;
  return (
    <div>
      <ProjectHeader actor={user} project={project} tab="list" />
      <div className="space-y-4 px-4 pb-10 md:px-6">
        <Filters path={path} values={values} people={people} labels={labels} />
        {result.issues.length ? (
          <IssueRows issues={result.issues} />
        ) : Object.keys(values).length ? (
          <Empty title="No issues match">Try a different search or clear the filters.</Empty>
        ) : (
          <Empty title="No issues yet">Use “New issue” to file the first one.</Empty>
        )}
        {(result.page > 1 || result.hasMore) && (
          <nav aria-label="Pages" className="flex justify-between">
            {result.page > 1 ? <Link className="btn btn-quiet" href={pageLink(result.page - 1)}>Newer</Link> : <span />}
            {result.hasMore && <Link className="btn btn-quiet" href={pageLink(result.page + 1)}>Older</Link>}
          </nav>
        )}
      </div>
    </div>
  );
}
