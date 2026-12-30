"use client";

import { Paperclip, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createIssueAction } from "@/app/actions";
import { fileSize } from "@/lib/format";
import { uploadFiles } from "@/lib/upload";
import type { Person } from "./bits";
import { type FieldValues, IssueFields, type LabelOption } from "./fields";
import { Dialog, ErrorText, OFFLINE } from "./ui";

type Props = {
  projectId: string;
  people: Person[];
  labels: LabelOption[];
  /** Files the new issue as a sub-issue of this one. */
  parent?: { id: string; ref: string };
};

export function NewIssueButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={props.parent ? "btn btn-ghost" : "btn btn-primary"} onClick={() => setOpen(true)}>
        <Plus className="size-4" /> {props.parent ? "Add sub-issue" : "New issue"}
      </button>
      <Dialog title={props.parent ? `New sub-issue of ${props.parent.ref}` : "New issue"} open={open} onClose={() => setOpen(false)}>
        <NewIssueForm {...props} onClose={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

function NewIssueForm({ projectId, people, labels, parent, onClose }: Props & { onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [fields, setFields] = useState<FieldValues>({
    type: parent ? "task" : "bug",
    status: "todo",
    priority: "none",
    assigneeId: null,
    labelIds: [],
  });
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    start(async () => {
      const result = await createIssueAction(projectId, { ...fields, title, description, parentId: parent?.id ?? null }).catch(() => null);
      if (!result?.ok) return setError(result?.error ?? OFFLINE);
      const problems = await uploadFiles(result.data.id, files);
      if (problems.length) {
        // The issue exists, so offer to open it rather than a second "Create".
        setCreated(result.data.ref);
        return setError(`${result.data.ref} was created, but: ${problems.join(" ")}`);
      }
      // Sub-issues are often added several at a time, so stay on the parent.
      if (parent) router.refresh();
      else router.push(`/issues/${result.data.ref}`);
      onClose();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="new-title" className="label">
          Title
        </label>
        <input
          id="new-title"
          className="field"
          data-autofocus
          required
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div>
        <label htmlFor="new-description" className="label">
          Description
        </label>
        <textarea
          id="new-description"
          className="field"
          rows={5}
          maxLength={50_000}
          placeholder="What happens, and what should happen? Markdown works here."
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <IssueFields
        projectId={projectId}
        people={people}
        labels={labels}
        values={fields}
        onChange={(change) => setFields((previous) => ({ ...previous, ...change }))}
      />
      <div>
        <label className="btn btn-quiet relative cursor-pointer focus-within:outline-2 focus-within:outline-accent">
          <Paperclip className="size-4" /> Attach files
          <input
            type="file"
            multiple
            className="sr-only"
            onChange={(event) => {
              const picked = [...(event.target.files ?? [])];
              event.target.value = "";
              setFiles((previous) => [...previous, ...picked]);
            }}
          />
        </label>
        {files.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm">
            {files.map((file, index) => (
              <li key={index} className="flex items-center gap-2">
                <span className="truncate">{file.name}</span>
                <span className="shrink-0 text-muted">{fileSize(file.size)}</span>
                <button
                  type="button"
                  className="btn btn-ghost h-7 px-1.5"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFiles((previous) => previous.filter((_, i) => i !== index))}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-quiet" onClick={onClose}>
          {created ? "Close" : "Cancel"}
        </button>
        {created ? (
          <button type="button" className="btn btn-primary" onClick={() => router.push(`/issues/${created}`)}>
            Open {created}
          </button>
        ) : (
          <button className="btn btn-primary" disabled={pending}>
            {pending ? "Creating…" : "Create issue"}
          </button>
        )}
      </div>
    </form>
  );
}
