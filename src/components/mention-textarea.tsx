"use client";

import clsx from "clsx";
import { useRef, useState } from "react";
import { Avatar, type Person } from "./bits";

/** A textarea that suggests teammates after "@". */
export function MentionTextarea({
  value,
  onChange,
  people,
  label,
  autoFocus,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  people: Person[];
  label: string;
  autoFocus?: boolean;
  onSubmit: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<{ text: string; start: number } | null>(null);
  const [selected, setSelected] = useState(0);

  const matches = query
    ? people
        .filter((person) => person.handle.startsWith(query.text) || person.name?.toLowerCase().split(/\s+/).some((word) => word.startsWith(query.text)))
        .slice(0, 6)
    : [];

  function track() {
    const area = ref.current;
    if (!area) return;
    const before = area.value.slice(0, area.selectionStart);
    const match = /(?:^|[\s(])@([a-z0-9-]*)$/i.exec(before);
    setQuery(match ? { text: match[1].toLowerCase(), start: before.length - match[1].length } : null);
    setSelected(0);
  }

  function pick(person: Person) {
    const area = ref.current;
    if (!area || !query) return;
    const caret = query.start + person.handle.length + 1;
    onChange(`${value.slice(0, query.start)}${person.handle} ${value.slice(area.selectionStart)}`);
    setQuery(null);
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(caret, caret);
    });
  }

  return (
    <div className="relative">
      <textarea
        ref={ref}
        className="field"
        rows={4}
        maxLength={20_000}
        aria-label={label}
        placeholder="Markdown works here. Type @ to mention someone."
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => {
          onChange(event.target.value);
          track();
        }}
        onClick={track}
        onBlur={() => setQuery(null)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onSubmit();
          } else if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setSelected((selected + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
          } else if (matches.length && (event.key === "Enter" || event.key === "Tab")) {
            event.preventDefault();
            pick(matches[selected]);
          } else if (query && event.key === "Escape") {
            event.stopPropagation();
            setQuery(null);
          }
        }}
      />
      {matches.length > 0 && (
        <ul className="absolute top-full left-0 z-20 mt-1 w-64 max-w-full overflow-hidden rounded-lg border bg-raised py-1 shadow-xl" aria-label="People">
          {matches.map((person, index) => (
            <li key={person.id}>
              <button
                type="button"
                tabIndex={-1}
                // Before blur, so the click is not lost.
                onPointerDown={(event) => {
                  event.preventDefault();
                  pick(person);
                }}
                className={clsx("flex h-10 w-full items-center gap-2 px-3 text-left text-sm", index === selected && "bg-hover")}
              >
                <Avatar person={person} size={20} />
                <span className="truncate">{person.name}</span>
                <span className="truncate text-muted">@{person.handle}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
