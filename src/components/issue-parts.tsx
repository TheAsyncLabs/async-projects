"use client";

import { FileText, Paperclip, Pencil, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import {
  addCommentAction,
  deleteAttachmentAction,
  deleteCommentAction,
  deleteIssueAction,
  editCommentAction,
  setParentAction,
  updateIssueAction,
} from "@/app/actions";
import { fileSize } from "@/lib/format";
import { uploadFiles } from "@/lib/upload";
import type { Person } from "./bits";
import { type FieldValues, IssueFields, type LabelOption } from "./fields";
import { MentionTextarea } from "./mention-textarea";
import { ConfirmButton, ErrorText, OFFLINE, useAction } from "./ui";

/** Title and description, with one Edit button for both. */
export function IssueBody({
  issueId,
  title,
  description,
  readOnly,
  children,
}: {
  issueId: string;
  title: string;
  description: string;
  readOnly: boolean;
  children: React.ReactNode;
}) {
  const [draft, setDraft] = useState<{ title: string; description: string } | null>(null);
  const { run, pending, error } = useAction();

  if (!draft)
    return (
      <div>
        <div className="flex items-start gap-3">
          <h1 className="min-w-0 flex-1 text-xl font-semibold wrap-anywhere md:text-2xl">{title}</h1>
          {!readOnly && (
            <button type="button" className="btn btn-quiet" onClick={() => setDraft({ title, description })}>
              <Pencil className="size-3.5" /> Edit
            </button>
          )}
        </div>
        <div className="mt-4">{description ? children : <p className="text-sm text-muted">No description.</p>}</div>
      </div>
    );

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () => updateIssueAction(issueId, draft),
          () => setDraft(null),
        );
      }}
    >
      <input
        className="field font-semibold"
        aria-label="Title"
        autoFocus
        required
        maxLength={200}
        value={draft.title}
        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
      />
      <textarea
        className="field"
        aria-label="Description"
        rows={12}
        maxLength={50_000}
        value={draft.description}
        onChange={(event) => setDraft({ ...draft, description: event.target.value })}
      />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={pending}>
          Save
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Settings save as soon as they change. */
export function IssueSettings({
  issueId,
  values: saved,
  ...rest
}: {
  issueId: string;
  values: FieldValues;
  people: Person[];
  labels: LabelOption[];
  projectId: string;
  disabled: boolean;
  formerAssignee: Person | null;
}) {
  const [values, change] = useOptimistic(saved, (old, next: Partial<FieldValues>) => ({ ...old, ...next }));
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  return (
    <div className="space-y-2">
      <IssueFields
        {...rest}
        values={values}
        onChange={(next) => {
          setError(null);
          start(async () => {
            change(next);
            const result = await updateIssueAction(issueId, next).catch(() => null);
            if (!result?.ok) setError(result?.error ?? OFFLINE);
          });
        }}
      />
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** Shows which issue this one belongs to, and lets you set or clear it. */
export function ParentIssue({
  issueId,
  projectKey,
  parent,
  readOnly,
}: {
  issueId: string;
  projectKey: string;
  parent: { ref: string; title: string } | null;
  readOnly: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { run, pending, error, setError } = useAction();
  if (!parent && readOnly) return null;
  const close = () => {
    setDraft(null);
    setError(null);
  };
  return (
    <section className="space-y-1.5">
      <h2 className="text-xs font-medium text-muted">Parent issue</h2>
      {parent ? (
        <div className="flex items-center gap-1 rounded-lg border bg-raised pl-3 text-sm">
          <Link href={`/issues/${parent.ref}`} className="flex min-w-0 flex-1 items-baseline gap-2 py-2 hover:underline">
            <span className="shrink-0 font-mono text-xs text-muted">{parent.ref}</span>
            <span className="truncate">{parent.title}</span>
          </Link>
          {!readOnly && (
            <button
              type="button"
              className="btn btn-ghost px-2"
              disabled={pending}
              aria-label={`Remove from ${parent.ref}`}
              title="Remove from parent"
              onClick={() => run(() => setParentAction(issueId, null))}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      ) : draft === null ? (
        <button type="button" className="btn btn-ghost -ml-2 px-2" onClick={() => setDraft("")}>
          <Plus className="size-4" /> Set parent
        </button>
      ) : (
        <form
          className="flex gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => setParentAction(issueId, draft), close);
          }}
        >
          <input
            autoFocus
            required
            className="field font-mono uppercase placeholder:normal-case"
            aria-label="Parent issue"
            placeholder={`${projectKey}-12`}
            maxLength={20}
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
            }}
          />
          <button className="btn btn-quiet" disabled={pending || !draft.trim()}>
            Set
          </button>
        </form>
      )}
      <ErrorText>{error}</ErrorText>
    </section>
  );
}

export function DeleteIssue({ issueId, issueRef, subIssues }: { issueId: string; issueRef: string; subIssues: number }) {
  return (
    <ConfirmButton
      label="Delete issue"
      confirmLabel="Delete issue"
      question={`Delete ${issueRef}, its comments and its files? This cannot be undone.${subIssues ? " Its sub-issues stay, without a parent." : ""}`}
      action={() => deleteIssueAction(issueId)}
    />
  );
}

export function Attachments({
  issueId,
  files,
  readOnly,
}: {
  issueId: string;
  files: { id: string; filename: string; contentType: string; size: number; canDelete: boolean }[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function add(picked: File[]) {
    if (!picked.length) return;
    setError(null);
    start(async () => {
      const problems = await uploadFiles(issueId, picked);
      if (problems.length) setError(problems.join(" "));
      router.refresh();
    });
  }

  return (
    <section
      aria-labelledby="files"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (!readOnly) add([...event.dataTransfer.files]);
      }}
    >
      <div className="flex items-center justify-between">
        <h2 id="files" className="text-sm font-medium">
          Files
        </h2>
        {!readOnly && (
          <label className="btn btn-ghost relative cursor-pointer focus-within:outline-2 focus-within:outline-accent">
            <Paperclip className="size-4" /> {busy ? "Uploading…" : "Attach"}
            <input
              type="file"
              multiple
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                const picked = [...(event.target.files ?? [])];
                event.target.value = "";
                add(picked);
              }}
            />
          </label>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
      {files.length > 0 ? (
        <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {files.map((file) => (
            <li key={file.id} className="min-w-0 overflow-hidden rounded-lg border bg-raised">
              <a href={`/api/attachments/${file.id}`} target="_blank" rel="noopener" className="block hover:opacity-85">
                {/^image\/(png|jpeg|gif|webp)$/.test(file.contentType) ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private file, checked per request
                  <img src={`/api/attachments/${file.id}`} alt={file.filename} className="h-28 w-full object-cover" loading="lazy" />
                ) : (
                  <span className="flex h-28 items-center justify-center bg-surface text-muted">
                    <FileText className="size-7" />
                  </span>
                )}
              </a>
              <div className="flex items-center gap-1 border-t py-1 pr-1 pl-2.5">
                <div className="min-w-0 flex-1 text-xs">
                  <p className="truncate" title={file.filename}>
                    {file.filename}
                  </p>
                  <p className="text-muted">{fileSize(file.size)}</p>
                </div>
                {file.canDelete && !readOnly && (
                  <ConfirmButton
                    label={<Trash2 className="size-3.5" aria-label={`Delete ${file.filename}`} />}
                    className="btn btn-ghost h-8 px-2"
                    confirmLabel="Delete file"
                    question={`Delete ${file.filename}? This cannot be undone.`}
                    action={() => deleteAttachmentAction(file.id)}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">No files yet.</p>
      )}
    </section>
  );
}

export function NewComment({ issueId, people }: { issueId: string; people: Person[] }) {
  const [body, setBody] = useState("");
  const { run, pending, error } = useAction();
  const submit = () => {
    if (!pending && body.trim())
      run(
        () => addCommentAction(issueId, body),
        () => setBody(""),
      );
  };
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <MentionTextarea label="Write a comment" value={body} onChange={setBody} people={people} onSubmit={submit} />
      <ErrorText>{error}</ErrorText>
      <button className="btn btn-primary" disabled={pending || !body.trim()}>
        {pending ? "Posting…" : "Comment"}
      </button>
    </form>
  );
}

/** Edit and delete for your own comment. `children` is the rendered comment. */
export function OwnComment({
  commentId,
  body,
  people,
  children,
}: {
  commentId: string;
  body: string;
  people: Person[];
  children: React.ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { run, pending, error } = useAction();

  if (draft === null)
    return (
      <>
        {children}
        <div className="mt-1.5 -ml-2 flex">
          <button type="button" className="btn btn-ghost h-7 px-2 text-xs" onClick={() => setDraft(body)}>
            Edit
          </button>
          <ConfirmButton
            label="Delete"
            className="btn btn-ghost h-7 px-2 text-xs"
            confirmLabel="Delete comment"
            question="Delete this comment? This cannot be undone."
            action={() => deleteCommentAction(commentId)}
          />
        </div>
      </>
    );

  const save = () => {
    if (!pending && draft.trim())
      run(
        () => editCommentAction(commentId, draft),
        () => setDraft(null),
      );
  };
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <MentionTextarea label="Edit comment" value={draft} onChange={setDraft} people={people} onSubmit={save} autoFocus />
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button className="btn btn-primary" disabled={pending || !draft.trim()}>
          Save
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
