import Link from "next/link";
import { timeAgo } from "@/lib/format";
import type { IssueSummary } from "@/server/services/issues";
import { Avatar, LabelChip, PriorityIcon, StatusBadge, SubIssueCount, TypeIcon } from "./bits";

/** `nested` rows sit under their parent already, so they do not repeat it. */
export function IssueRows({ issues, nested }: { issues: IssueSummary[]; nested?: boolean }) {
  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-raised">
      {issues.map((issue) => (
        <li key={issue.id}>
          <Link href={`/issues/${issue.ref}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 hover:bg-hover sm:flex-nowrap">
            <span className="flex shrink-0 items-center gap-2 text-xs text-muted sm:w-28">
              <TypeIcon type={issue.type} />
              <span className="font-mono">{issue.ref}</span>
            </span>
            <span className="order-last w-full min-w-0 text-sm font-medium wrap-anywhere sm:order-none sm:w-auto sm:flex-1 sm:truncate">
              {issue.title}
              {issue.parentRef && !nested && <span className="ml-2 font-mono text-xs font-normal text-muted">in {issue.parentRef}</span>}
            </span>
            <SubIssueCount done={issue.subIssuesDone} total={issue.subIssues} />
            <span className="hidden gap-1 lg:flex">
              {issue.labels.slice(0, 3).map((label) => (
                <LabelChip key={label.id} label={label} />
              ))}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-3 sm:ml-0">
              <span className="sm:w-26">
                <StatusBadge status={issue.status} />
              </span>
              <span className="hidden w-24 text-right text-xs text-muted md:block">{timeAgo(issue.updatedAt)}</span>
              <PriorityIcon priority={issue.priority} />
              <Avatar person={issue.assignee} size={22} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
