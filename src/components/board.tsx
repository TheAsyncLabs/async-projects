"use client";

import {
  closestCenter,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragMoveEvent,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import clsx from "clsx";
import Link from "next/link";
import { useId, useOptimistic, useState, useTransition } from "react";
import { moveIssueAction } from "@/app/actions";
import { STATUSES, STATUS_LABEL, type Status } from "@/lib/constants";
import type { IssueSummary } from "@/server/services/issues";
import { Avatar, LabelChip, PriorityIcon, StatusDot, SubIssueCount, TypeIcon } from "./bits";
import { ErrorText, OFFLINE } from "./ui";

type Target = { status: Status; beforeId: string | null };

function applyMove(issues: IssueSummary[], move: Target & { id: string }) {
  const moved = issues.find((issue) => issue.id === move.id);
  if (!moved) return issues;
  const rest = issues.filter((issue) => issue.id !== move.id);
  const index = rest.findIndex((issue) => issue.id === move.beforeId);
  rest.splice(index === -1 ? rest.length : index, 0, { ...moved, status: move.status });
  return rest;
}

/** The card under the pointer, else its column, else (in a gap) the nearest column. */
const collision: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCenter(args); // Moving with the keyboard.
  const hits = pointerWithin(args);
  if (!hits.length)
    return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter(({ id }) => isColumn(id)) });
  return hits.sort((a, b) => Number(isColumn(a.id)) - Number(isColumn(b.id)));
};
const isColumn = (id: string | number) => STATUSES.includes(id as Status);

export function Board({
  issues: saved,
  moreDone,
  projectKey,
  readOnly,
}: {
  issues: IssueSummary[];
  moreDone: boolean;
  projectKey: string;
  readOnly: boolean;
}) {
  const [issues, moveNow] = useOptimistic(saved, applyMove);
  const [, start] = useTransition();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // A short press picks a card up, so a normal swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );

  function targetOf({ active, over }: DragMoveEvent | DragEndEvent): Target | null {
    if (!over) return null;
    if (isColumn(over.id)) return { status: over.id as Status, beforeId: null };
    const card = issues.find((issue) => issue.id === over.id);
    if (!card) return null;
    if (card.id === active.id) return null;
    const dragged = active.rect.current.translated;
    const below = dragged ? dragged.top + dragged.height / 2 > over.rect.top + over.rect.height / 2 : false;
    if (!below) return { status: card.status, beforeId: card.id };
    const column = issues.filter((issue) => issue.status === card.status && issue.id !== active.id);
    return { status: card.status, beforeId: column[column.indexOf(card) + 1]?.id ?? null };
  }

  function onDragEnd(event: DragEndEvent) {
    const next = targetOf(event);
    setActiveId(null);
    setTarget(null);
    if (!next) return;
    const issueId = String(event.active.id);
    setError(null);
    start(async () => {
      moveNow({ id: issueId, ...next });
      const result = await moveIssueAction(issueId, next).catch(() => null);
      if (!result?.ok) setError(result?.error ?? OFFLINE);
    });
  }

  const active = issues.find((issue) => issue.id === activeId);
  const nameOf = (id: string | number) => {
    if (isColumn(id)) return STATUS_LABEL[id as Status];
    const issue = issues.find((candidate) => candidate.id === id);
    return issue ? `${issue.ref} in ${STATUS_LABEL[issue.status]}` : "";
  };
  return (
    <DndContext
      id={id}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
          onDragOver: ({ over }) => (over ? `Over ${nameOf(over.id)}.` : undefined),
          onDragEnd: ({ over }) => (over ? `Dropped on ${nameOf(over.id)}.` : "Dropped."),
          onDragCancel: () => "Move cancelled.",
        },
      }}
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={({ active }) => setActiveId(String(active.id))}
      onDragMove={(event) => {
        const next = targetOf(event);
        setTarget((old) => (old?.status === next?.status && old?.beforeId === next?.beforeId ? old : next));
      }}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setTarget(null);
      }}
    >
      <div className="px-4 md:px-6">
        <ErrorText>{error}</ErrorText>
      </div>
      <div
        className={clsx(
          "flex flex-1 gap-3 overflow-x-auto px-4 pb-4 md:px-6",
          !activeId && "snap-x snap-mandatory scroll-px-4 md:snap-none",
        )}
      >
        {STATUSES.map((status) => (
          <Column
            key={status}
            status={status}
            issues={issues.filter((issue) => issue.status === status)}
            target={target?.status === status ? target : null}
            activeId={activeId}
            readOnly={readOnly}
          >
            {status === "done" && moreDone && (
              <Link href={`/p/${projectKey}/list?status=done`} className="block p-2 text-center text-sm text-accent-text underline">
                See all done issues
              </Link>
            )}
          </Column>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>{active && <Card issue={active} lifted />}</DragOverlay>
    </DndContext>
  );
}

function Column({
  status,
  issues,
  target,
  activeId,
  readOnly,
  children,
}: {
  status: Status;
  issues: IssueSummary[];
  target: Target | null;
  activeId: string | null;
  readOnly: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      aria-label={STATUS_LABEL[status]}
      className={clsx(
        "flex min-h-72 w-[82vw] max-w-80 shrink-0 snap-start flex-col rounded-xl border bg-surface md:w-auto md:max-w-none md:min-w-44 md:flex-1",
        target && "border-accent",
      )}
    >
      <h2 className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium">
        <StatusDot status={status} />
        {STATUS_LABEL[status]}
        <span className="font-normal text-muted">{issues.length}</span>
      </h2>
      <ul className="flex flex-1 flex-col gap-2 px-2 pb-2">
        {issues.map((issue) => (
          <DraggableCard
            key={issue.id}
            issue={issue}
            marked={target?.beforeId === issue.id}
            dragging={activeId === issue.id}
            readOnly={readOnly}
          />
        ))}
        {target && target.beforeId === null && <li aria-hidden className="h-0.5 rounded bg-accent" />}
        {children && <li>{children}</li>}
      </ul>
    </section>
  );
}

function DraggableCard({
  issue,
  marked,
  dragging,
  readOnly,
}: {
  issue: IssueSummary;
  marked: boolean;
  dragging: boolean;
  readOnly: boolean;
}) {
  const drag = useDraggable({ id: issue.id, disabled: readOnly });
  const drop = useDroppable({ id: issue.id, disabled: readOnly });
  return (
    <li
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      {...drag.listeners}
      {...(readOnly ? {} : drag.attributes)}
      role="listitem"
      aria-roledescription={readOnly ? undefined : "draggable issue"}
      aria-label={readOnly ? undefined : `${issue.ref} ${issue.title}. Press space to move.`}
      className={clsx("relative touch-manipulation rounded-lg select-none", dragging && "opacity-40")}
    >
      {marked && <span aria-hidden className="absolute inset-x-0 -top-[5px] h-0.5 rounded bg-accent" />}
      <Card issue={issue} />
    </li>
  );
}

function Card({ issue, lifted }: { issue: IssueSummary; lifted?: boolean }) {
  return (
    <Link
      href={`/issues/${issue.ref}`}
      draggable={false}
      className={clsx(
        "block rounded-lg border bg-raised p-3 shadow-card hover:border-muted/50 [-webkit-touch-callout:none]",
        lifted && "rotate-2 border-accent shadow-xl",
      )}
    >
      <span className="flex items-center gap-1.5 text-xs text-muted">
        <TypeIcon type={issue.type} />
        <span className="font-mono">{issue.ref}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <PriorityIcon priority={issue.priority} />
          <Avatar person={issue.assignee} size={20} />
        </span>
      </span>
      {issue.parentRef && <span className="mt-1.5 block font-mono text-xs text-muted">in {issue.parentRef}</span>}
      <span className="mt-1.5 line-clamp-3 block text-sm leading-snug font-medium wrap-anywhere">{issue.title}</span>
      {(issue.labels.length > 0 || issue.subIssues > 0) && (
        <span className="mt-2 flex flex-wrap gap-1">
          <SubIssueCount done={issue.subIssuesDone} total={issue.subIssues} />
          {issue.labels.map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
        </span>
      )}
    </Link>
  );
}
