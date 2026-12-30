"use client";

import { useActionState, useState } from "react";
import {
  changeRoleAction,
  createProjectAction,
  deleteLabelAction,
  inviteAction,
  linkRepoAction,
  markMentionsReadAction,
  removeMemberAction,
  type Result,
  revokeInviteAction,
  setArchivedAction,
  setProjectAccessAction,
  unlinkRepoAction,
  updateProfileAction,
  updateProjectAction,
} from "@/app/actions";
import type { Role } from "@/lib/constants";
import { Avatar, type Person } from "./bits";
import type { LabelOption } from "./fields";
import { ConfirmButton, ErrorText, useAction } from "./ui";

function Outcome({ state, success }: { state: Result<unknown> | null; success: string }) {
  if (!state) return null;
  return state.ok ? (
    <p role="status" className="text-sm wrap-anywhere text-good">
      {success}
    </p>
  ) : (
    <ErrorText>{state.error}</ErrorText>
  );
}

const suggestKey = (name: string) => {
  const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const key = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? "").slice(0, 3);
  return key.replace(/^\d+/, "").slice(0, 6);
};

export function NewProjectForm() {
  const [state, action, pending] = useActionState(createProjectAction, null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [key, setKey] = useState<string | null>(null);
  const [isPrivate, setIsPrivate] = useState(false);
  const shownKey = key ?? suggestKey(name);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="name">
          Name
        </label>
        <input id="name" name="name" className="field" required maxLength={80} autoFocus value={name} onChange={(event) => setName(event.target.value)} />
      </div>
      <div>
        <label className="label" htmlFor="key">
          Key
        </label>
        <input
          id="key"
          name="key"
          className="field w-32! font-mono uppercase"
          required
          minLength={2}
          maxLength={6}
          pattern="[A-Za-z][A-Za-z0-9]{1,5}"
          title="2 to 6 letters or numbers, starting with a letter"
          autoComplete="off"
          value={shownKey}
          onChange={(event) => setKey(event.target.value.toUpperCase())}
        />
        <p className="mt-1.5 text-sm text-muted">Issues will read {shownKey || "WEB"}-1, {shownKey || "WEB"}-2. The key cannot be changed later.</p>
      </div>
      <div>
        <label className="label" htmlFor="description">
          Description <span className="font-normal text-muted">(optional)</span>
        </label>
        <input id="description" name="description" className="field" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
      </div>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" name="private" className="mt-0.5 size-4 shrink-0 accent-accent" checked={isPrivate} onChange={(event) => setIsPrivate(event.target.checked)} />
        <span>
          <span className="block font-medium">Private</span>
          <span className="text-muted">Only admins and the people you choose next can see it.</span>
        </span>
      </label>
      <Outcome state={state} success="" />
      <button className="btn btn-primary" disabled={pending}>
        Create project
      </button>
    </form>
  );
}

export function ProjectForm({ projectId, name, description }: { projectId: string; name: string; description: string }) {
  const [state, action, pending] = useActionState(updateProjectAction.bind(null, projectId), null);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="name">
          Name
        </label>
        <input id="name" name="name" className="field" required maxLength={80} defaultValue={name} key={name} />
      </div>
      <div>
        <label className="label" htmlFor="description">
          Description
        </label>
        <input id="description" name="description" className="field" maxLength={500} defaultValue={description} key={description} />
      </div>
      <Outcome state={state} success="Saved." />
      <button className="btn btn-primary" disabled={pending}>
        Save
      </button>
    </form>
  );
}

export function ProjectAccess({
  projectId,
  isPrivate,
  people,
}: {
  projectId: string;
  isPrivate: boolean;
  people: (Person & { hasAccess: boolean })[];
}) {
  const { run, pending, error } = useAction();
  const [restricted, setRestricted] = useState(isPrivate);
  const [chosen, setChosen] = useState(() => new Set(people.filter((person) => person.hasAccess).map((person) => person.id)));
  const [saved, setSaved] = useState(false);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
    setSaved(false);
  };
  const options = [
    { value: false, label: "Everyone", hint: "All members can see and work in this project." },
    { value: true, label: "Private", hint: "Only admins and the people you choose. Nobody else can tell it exists." },
  ];
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        run(
          () => setProjectAccessAction(projectId, { private: restricted, memberIds: restricted ? [...chosen] : [] }),
          () => setSaved(true),
        );
      }}
    >
      <fieldset className="space-y-2.5" disabled={pending}>
        <legend className="sr-only">Who can see this project</legend>
        {options.map(({ value, label, hint }) => (
          <label key={label} className="flex items-start gap-2.5 text-sm">
            <input
              type="radio"
              name="access"
              className="mt-0.5 size-4 shrink-0 accent-accent"
              checked={restricted === value}
              onChange={() => {
                setRestricted(value);
                setSaved(false);
              }}
            />
            <span>
              <span className="block font-medium">{label}</span>
              <span className="text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {restricted &&
        (people.length ? (
          <fieldset className="max-h-72 divide-y overflow-y-auto rounded-lg border" disabled={pending}>
            <legend className="sr-only">People with access</legend>
            {people.map((person) => (
              <label key={person.id} className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-hover">
                <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={chosen.has(person.id)} onChange={() => toggle(person.id)} />
                <Avatar person={person} />
                <span className="truncate">{person.name ?? person.handle}</span>
                <span className="ml-auto truncate text-muted">@{person.handle}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="text-sm text-muted">There is nobody to choose yet. Everyone here is an admin, and admins see every project.</p>
        ))}
      <ErrorText>{error}</ErrorText>
      {saved && (
        <p role="status" className="text-sm text-good">
          Saved.
        </p>
      )}
      <button className="btn btn-primary" disabled={pending}>
        Save access
      </button>
    </form>
  );
}

export function ArchiveProject({ projectId, name, archived }: { projectId: string; name: string; archived: boolean }) {
  const { run, pending, error } = useAction();
  if (archived)
    return (
      <>
        <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(() => setArchivedAction(projectId, false))}>
          Restore project
        </button>
        <ErrorText>{error}</ErrorText>
      </>
    );
  return (
    <ConfirmButton
      label="Archive project"
      confirmLabel="Archive project"
      question={`Archive ${name}? It becomes read-only and leaves the sidebar. You can restore it at any time.`}
      action={() => setArchivedAction(projectId, true)}
    />
  );
}

export function LabelList({ labels }: { labels: (LabelOption & { uses: number })[] }) {
  if (!labels.length) return <p className="text-sm text-muted">No labels yet. Anyone can add one while filing an issue.</p>;
  return (
    <ul className="divide-y rounded-lg border">
      {labels.map((label) => (
        <li key={label.id} className="flex items-center gap-2.5 py-1.5 pr-2 pl-3 text-sm">
          <span className="size-2.5 rounded-full" style={{ background: label.color }} />
          <span className="truncate">{label.name}</span>
          <span className="ml-auto text-muted">
            {label.uses} {label.uses === 1 ? "issue" : "issues"}
          </span>
          <ConfirmButton
            label="Delete"
            className="btn btn-ghost h-8 px-2"
            confirmLabel="Delete label"
            question={`Delete the label ${label.name}? It will be removed from ${label.uses} ${label.uses === 1 ? "issue" : "issues"}.`}
            action={() => deleteLabelAction(label.id)}
          />
        </li>
      ))}
    </ul>
  );
}

export function LinkRepoForm({ projectId, repos }: { projectId: string; repos: { id: number; fullName: string }[] }) {
  const [state, action, pending] = useActionState(linkRepoAction.bind(null, projectId), null);
  return (
    <form action={action} className="space-y-3">
      <div className="flex gap-2">
        <select name="repoId" className="field" aria-label="Repository" required defaultValue="">
          <option value="" disabled>
            Choose a repository
          </option>
          {repos.map((repo) => (
            <option key={repo.id} value={repo.id}>
              {repo.fullName}
            </option>
          ))}
        </select>
        <button className="btn btn-primary" disabled={pending}>
          Link
        </button>
      </div>
      <Outcome state={state} success="Linked." />
    </form>
  );
}

export function UnlinkRepo({ projectId, repo }: { projectId: string; repo: string }) {
  return (
    <ConfirmButton
      label="Unlink"
      className="btn btn-quiet"
      confirmLabel="Unlink repository"
      question={`Unlink ${repo}? Its pull requests will stop updating this project's issues.`}
      action={() => unlinkRepoAction(projectId)}
    />
  );
}

const inviteMessage = ({ email, emailed, signInUrl }: { email: string; emailed: boolean; signInUrl: string }) =>
  emailed ? `Invited ${email}.` : `${email} can now sign in with GitHub. Send them this address: ${signInUrl}`;

export function InviteForm() {
  const [state, action, pending] = useActionState(inviteAction, null);
  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input name="email" type="email" required className="field" placeholder="name@company.com" aria-label="Email address" autoComplete="off" />
        <select name="role" className="field sm:w-32!" aria-label="Role" defaultValue="member">
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </select>
        <button className="btn btn-primary h-10 sm:h-9" disabled={pending}>
          Invite
        </button>
      </div>
      <Outcome state={state} success={state?.ok ? inviteMessage(state.data) : ""} />
    </form>
  );
}

export function RevokeInvite({ email }: { email: string }) {
  const { run, pending, error } = useAction();
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => run(() => revokeInviteAction(email))}>
        Revoke
      </button>
    </>
  );
}

export function MemberControls({ userId, name, role, isYou }: { userId: string; name: string; role: Role; isYou: boolean }) {
  const { run, pending, error } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ErrorText>{error}</ErrorText>
      <select
        className="field w-28!"
        aria-label={`Role for ${name}`}
        value={role}
        disabled={pending}
        onChange={(event) => run(() => changeRoleAction(userId, event.target.value as Role))}
      >
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </select>
      <ConfirmButton
        label={isYou ? "Leave" : "Remove"}
        className="btn btn-ghost"
        confirmLabel={isYou ? "Leave workspace" : "Remove member"}
        question={
          isYou
            ? "Leave this workspace? You will be signed out and need a new invite to return."
            : `Remove ${name}? They are signed out at once. Their issues and comments stay.`
        }
        action={() => removeMemberAction(userId)}
      />
    </div>
  );
}

export function ProfileForm({ name, handle }: { name: string; handle: string }) {
  const [state, action, pending] = useActionState(updateProfileAction, null);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="name">
          Name
        </label>
        <input id="name" name="name" className="field" required maxLength={80} defaultValue={name} key={name} autoComplete="name" />
      </div>
      <div>
        <label className="label" htmlFor="handle">
          Handle
        </label>
        <input id="handle" name="handle" className="field" required maxLength={30} defaultValue={handle} key={handle} autoCapitalize="none" autoComplete="off" />
        <p className="mt-1.5 text-sm text-muted">Teammates type @{handle} to mention you.</p>
      </div>
      <Outcome state={state} success="Saved." />
      <button className="btn btn-primary" disabled={pending}>
        Save
      </button>
    </form>
  );
}

export function MarkAllRead() {
  const { run, pending, error } = useAction();
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn btn-quiet" disabled={pending} onClick={() => run(markMentionsReadAction)}>
        Mark all as read
      </button>
    </>
  );
}
