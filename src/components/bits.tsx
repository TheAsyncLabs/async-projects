import clsx from "clsx";
import { Bug, ChevronsUp, ChevronUp, ChevronDown, Equal, Minus, Sparkles, SquareCheck } from "lucide-react";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  TYPE_LABEL,
  type IssueType,
  type Priority,
  type Status,
} from "@/lib/constants";

const TYPE_ICON = { bug: Bug, task: SquareCheck, feature: Sparkles };
const TYPE_COLOR = { bug: "text-danger", task: "text-muted", feature: "text-accent-text" };

export function TypeIcon({ type }: { type: IssueType }) {
  const Icon = TYPE_ICON[type];
  return <Icon className={clsx("size-4 shrink-0", TYPE_COLOR[type])} role="img" aria-label={TYPE_LABEL[type]} />;
}

const PRIORITY_ICON = { urgent: ChevronsUp, high: ChevronUp, medium: Equal, low: ChevronDown, none: Minus };
const PRIORITY_COLOR = {
  urgent: "text-danger",
  high: "text-accent-text",
  medium: "text-muted",
  low: "text-muted",
  none: "text-muted opacity-50",
};

export function PriorityIcon({ priority }: { priority: Priority }) {
  const Icon = PRIORITY_ICON[priority];
  return (
    <Icon
      className={clsx("size-4 shrink-0", PRIORITY_COLOR[priority])}
      role="img"
      aria-label={priority === "none" ? "No priority" : `${PRIORITY_LABEL[priority]} priority`}
    />
  );
}

/** A ring that fills as work moves along, so status never depends on colour alone. */
export function StatusDot({ status }: { status: Status }) {
  const fill = { todo: 0, in_progress: 0.4, in_review: 0.75, done: 1 }[status];
  const color = { todo: "text-muted", in_progress: "text-accent", in_review: "text-[#8b5cf6]", done: "text-good" }[status];
  return (
    <svg viewBox="0 0 16 16" className={clsx("size-3.5 shrink-0 -rotate-90", color)} aria-hidden>
      <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle
        cx="8"
        cy="8"
        r="2.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeDasharray={`${fill * 14.14} 14.14`}
      />
    </svg>
  );
}

/** "1/3" with a ring, for an issue that has sub-issues. */
export function SubIssueCount({ done, total }: { done: number; total: number }) {
  if (!total) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 text-xs text-muted"
      role="img"
      aria-label={`${done} of ${total} sub-issues done`}
    >
      <svg viewBox="0 0 16 16" className={clsx("size-3 -rotate-90", done === total ? "text-good" : "text-accent")} aria-hidden>
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2.5" pathLength={1} strokeDasharray={`${done / total} 1`} />
      </svg>
      {done}/{total}
    </span>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      <StatusDot status={status} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export type Person = { id: string; name: string | null; handle: string; image: string | null };

export function Avatar({ person, size = 24 }: { person: Person | null; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (!person)
    return <span style={style} className="shrink-0 rounded-full border border-dashed border-muted/50" title="Unassigned" />;
  const name = person.name ?? person.handle;
  if (person.image?.startsWith("https://avatars.githubusercontent.com/"))
    // eslint-disable-next-line @next/next/no-img-element -- tiny, already sized by GitHub
    return <img src={person.image} alt={name} title={name} style={style} className="shrink-0 rounded-full" />;
  const hue = [...person.id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 7);
  return (
    <span
      style={{ ...style, background: `oklch(0.42 0.09 ${hue})` }}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      title={name}
      role="img"
      aria-label={name}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function LabelChip({ label }: { label: { name: string; color: string } }) {
  return (
    <span className="inline-flex max-w-40 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs text-muted">
      <span className="size-2 shrink-0 rounded-full" style={{ background: label.color }} />
      <span className="truncate">{label.name}</span>
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}
