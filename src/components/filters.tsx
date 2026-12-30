"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL, TYPES, TYPE_LABEL } from "@/lib/constants";
import type { Person } from "./bits";
import type { LabelOption } from "./fields";

type Values = Record<string, string>;

/** The filters live in the address, so a filtered list can be shared or bookmarked. */
export function Filters({ path, values, people, labels }: { path: string; values: Values; people: Person[]; labels: LabelOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(values.q ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply(change: Values) {
    clearTimeout(timer.current);
    const params = new URLSearchParams(Object.entries({ ...values, q, ...change }).filter(([, value]) => value));
    start(() => router.replace(params.size ? `${path}?${params}` : path, { scroll: false }));
  }

  const selects: { name: string; label: string; options: [string, string][] }[] = [
    { name: "status", label: "Any status", options: [["open", "Open"], ...STATUSES.map((s): [string, string] => [s, STATUS_LABEL[s]])] },
    { name: "assignee", label: "Anyone", options: [["me", "Assigned to me"], ["none", "Unassigned"], ...people.map((p): [string, string] => [p.id, p.name ?? p.handle])] },
    { name: "type", label: "Any type", options: TYPES.map((t) => [t, TYPE_LABEL[t]]) },
    { name: "priority", label: "Any priority", options: PRIORITIES.map((p) => [p, PRIORITY_LABEL[p]]) },
    { name: "label", label: "Any label", options: labels.map((l) => [l.id, l.name]) },
  ];

  return (
    <div role="search" className="space-y-2" aria-busy={pending}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
        <input
          type="search"
          className="field pl-9"
          placeholder="Search titles, descriptions or an issue number"
          aria-label="Search issues"
          value={q}
          onChange={(event) => {
            const next = event.target.value;
            setQ(next);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => apply({ q: next }), 250);
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {selects.map(({ name, label, options }) => (
          <select key={name} className="field sm:w-auto!" aria-label={label} value={values[name] ?? ""} onChange={(event) => apply({ [name]: event.target.value })}>
            <option value="">{label}</option>
            {options.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        ))}
        {Object.values(values).some(Boolean) && (
          <button
            type="button"
            className="btn btn-ghost h-10 sm:h-9"
            onClick={() => {
              setQ("");
              apply({ q: "", status: "", assignee: "", type: "", priority: "", label: "" });
            }}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
