import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { Avatar, Empty, StatusDot } from "@/components/bits";
import { IssueRows } from "@/components/issue-rows";
import { PERSON_STATUS_LIMIT, STATUS_LABEL, type Status } from "@/lib/constants";
import { getPersonStatus } from "@/server/services/issues";
import { orNotFound, requireAdminPage } from "@/server/session";

type Props = { params: Promise<{ id: string }> };
const load = cache(async (id: string) => orNotFound(getPersonStatus(await requireAdminPage(), id === "unassigned" ? null : id)));
const nameOf = (person: { name: string | null; handle: string } | null) => (person ? (person.name ?? person.handle) : "Unassigned");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `${nameOf((await load((await params).id)).person)} status` };
}

// What they are working on comes first, what is finished last.
const ORDER: Status[] = ["in_progress", "in_review", "todo", "done"];

export default async function PersonStatusPage({ params }: Props) {
  const { person, columns } = await load((await params).id);
  const sections = ORDER.map((status) => columns.find((column) => column.status === status)!).filter((column) => column.issues.length);
  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 md:px-8 md:py-10">
      <div className="space-y-3">
        <Link href="/status" className="text-sm text-muted hover:text-ink hover:underline">
          Team status
        </Link>
        <h1 className="flex items-center gap-3 text-xl font-semibold">
          <Avatar person={person} size={32} />
          <span className="wrap-anywhere">{nameOf(person)}</span>
        </h1>
      </div>
      {sections.map(({ status, issues, hasMore }) => (
        <section key={status} className="space-y-3">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <StatusDot status={status} />
            {status === "done" ? "Solved" : STATUS_LABEL[status]}
            <span className="font-normal text-muted">{hasMore ? `latest ${PERSON_STATUS_LIMIT}` : issues.length}</span>
          </h2>
          <IssueRows issues={issues} />
        </section>
      ))}
      {!sections.length && <Empty title="No issues">{person ? "Nothing is assigned to this person." : "Every issue has someone on it."}</Empty>}
    </div>
  );
}
