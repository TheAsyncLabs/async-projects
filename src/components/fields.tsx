"use client";

import clsx from "clsx";
import { Check, Plus } from "lucide-react";
import { useId, useState } from "react";
import { createLabelAction } from "@/app/actions";
import {
  LABEL_COLORS,
  PRIORITIES,
  PRIORITY_LABEL,
  STATUSES,
  STATUS_LABEL,
  TYPES,
  TYPE_LABEL,
  type IssueType,
  type Priority,
  type Status,
} from "@/lib/constants";
import type { Person } from "./bits";
import { ErrorText, useAction } from "./ui";

export type LabelOption = { id: string; name: string; color: string };
export type FieldValues = {
  type: IssueType;
  status: Status;
  priority: Priority;
  assigneeId: string | null;
  labelIds: string[];
};

function Select({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  options: [value: string, label: string][];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted">
        {label}
      </label>
      <select id={id} className="field" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The issue settings, shared by the "New issue" form and the issue page. */
export function IssueFields({
  values,
  onChange,
  people,
  labels,
  projectId,
  disabled,
  formerAssignee,
}: {
  values: FieldValues;
  onChange: (change: Partial<FieldValues>) => void;
  people: Person[];
  labels: LabelOption[];
  projectId: string;
  disabled?: boolean;
  formerAssignee?: Person | null;
}) {
  const assignees: [string, string][] = [["", "Unassigned"], ...people.map((p): [string, string] => [p.id, p.name ?? p.handle])];
  if (formerAssignee && !people.some((person) => person.id === formerAssignee.id))
    assignees.push([formerAssignee.id, `${formerAssignee.name ?? formerAssignee.handle} (no access)`]);
  return (
    <div className="grid grid-cols-2 gap-3">
      <Select
        label="Status"
        value={values.status}
        disabled={disabled}
        options={STATUSES.map((status) => [status, STATUS_LABEL[status]])}
        onChange={(status) => onChange({ status: status as Status })}
      />
      <Select
        label="Assignee"
        value={values.assigneeId ?? ""}
        disabled={disabled}
        options={assignees}
        onChange={(id) => onChange({ assigneeId: id || null })}
      />
      <Select
        label="Type"
        value={values.type}
        disabled={disabled}
        options={TYPES.map((type) => [type, TYPE_LABEL[type]])}
        onChange={(type) => onChange({ type: type as IssueType })}
      />
      <Select
        label="Priority"
        value={values.priority}
        disabled={disabled}
        options={PRIORITIES.map((priority) => [priority, PRIORITY_LABEL[priority]])}
        onChange={(priority) => onChange({ priority: priority as Priority })}
      />
      <LabelPicker
        projectId={projectId}
        labels={labels}
        chosen={values.labelIds}
        disabled={disabled}
        onChange={(labelIds) => onChange({ labelIds })}
      />
    </div>
  );
}

function LabelPicker({
  projectId,
  labels,
  chosen,
  onChange,
  disabled,
}: {
  projectId: string;
  labels: LabelOption[];
  chosen: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const [created, setCreated] = useState<LabelOption[]>([]);
  const [name, setName] = useState<string | null>(null);
  const { run, pending, error } = useAction();
  const all = [...labels, ...created.filter((label) => !labels.some((known) => known.id === label.id))];

  function create() {
    const color = LABEL_COLORS[all.length % LABEL_COLORS.length];
    run(
      () => createLabelAction(projectId, { name: name ?? "", color }),
      (label) => {
        setCreated((previous) => [...previous, label]);
        setName(null);
        onChange([...chosen, label.id]);
      },
    );
  }

  return (
    <fieldset className="col-span-2 min-w-0" disabled={disabled}>
      <legend className="mb-1 text-xs font-medium text-muted">Labels</legend>
      <div className="flex flex-wrap gap-1.5">
        {all.map((label) => {
          const on = chosen.includes(label.id);
          return (
            <button
              key={label.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? chosen.filter((id) => id !== label.id) : [...chosen, label.id])}
              className={clsx(
                "inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-2.5 text-xs sm:h-7",
                on ? "border-ink/40 bg-hover font-medium" : "text-muted hover:bg-hover",
              )}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ background: label.color }} />
              <span className="truncate">{label.name}</span>
              {on && <Check className="size-3 shrink-0" />}
            </button>
          );
        })}
        {name === null ? (
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed px-2.5 text-xs text-muted hover:bg-hover sm:h-7"
            onClick={() => setName("")}
          >
            <Plus className="size-3" /> New label
          </button>
        ) : (
          <span className="flex gap-1.5">
            <input
              autoFocus
              className="field h-8! w-32"
              aria-label="New label name"
              maxLength={30}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  create();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setName(null);
                }
              }}
            />
            <button type="button" className="btn btn-quiet h-8" disabled={pending || !name.trim()} onClick={create}>
              Add
            </button>
          </span>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </fieldset>
  );
}
