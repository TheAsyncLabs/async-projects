import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { Empty } from "@/components/bits";
import { MarkAllRead } from "@/components/forms";
import { timeAgo } from "@/lib/format";
import { listMentions } from "@/server/services/comments";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Mentions" };

export default async function InboxPage() {
  const mentions = await listMentions(await requireUser());
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 md:px-8 md:py-10">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Mentions</h1>
        {mentions.some((mention) => !mention.readAt) && <MarkAllRead />}
      </div>
      {mentions.length ? (
        <ul className="divide-y overflow-hidden rounded-xl border bg-raised">
          {mentions.map((mention) => {
            const ref = `${mention.projectKey}-${mention.issueNumber}`;
            return (
              <li key={mention.commentId}>
                <Link href={`/issues/${ref}#comment-${mention.commentId}`} className="flex gap-3 px-4 py-3 hover:bg-hover">
                  <span className={clsx("mt-1.5 size-2 shrink-0 rounded-full", !mention.readAt && "bg-accent")}>
                    {!mention.readAt && <span className="sr-only">Unread</span>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">
                      <span className="font-medium">{mention.authorName ?? "Former member"}</span>
                      <span className="text-muted"> in </span>
                      <span className="font-mono text-xs">{ref}</span> {mention.issueTitle}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-sm text-muted wrap-anywhere">{mention.body}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">{timeAgo(mention.createdAt)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty title="No mentions yet">When someone writes @ and your handle in a comment, it shows up here.</Empty>
      )}
    </div>
  );
}
