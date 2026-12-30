import type { Metadata } from "next";
import Link from "next/link";
import { Avatar, StatusDot } from "@/components/bits";
import { STATUSES, STATUS_LABEL, type Status } from "@/lib/constants";
import { getTeamStatus } from "@/server/services/issues";
import { requireAdminPage } from "@/server/session";

export const metadata: Metadata = { title: "Team status" };

// "Solved" reads better than "Done" when it is about a person.
const HEADING: Record<Status, string> = { ...STATUS_LABEL, done: "Solved" };

export default async function StatusPage() {
  const user = await requireAdminPage();
  const { people, unassigned } = await getTeamStatus(user);
  const all = [...people, unassigned];
  const total = (status: Status) => all.reduce((sum, row) => sum + row.counts[status], 0);
  const sum = (counts: Record<Status, number>) => STATUSES.reduce((all, status) => all + counts[status], 0);
  const totals = Object.fromEntries(STATUSES.map((status) => [status, total(status)])) as Record<Status, number>;
  const cells = (counts: Record<Status, number>) => (
    <>
      <td className="hidden px-3 py-2.5 text-right font-medium tabular-nums sm:table-cell">{sum(counts)}</td>
      {STATUSES.map((status) => (
        <td key={status} className={`px-1.5 py-2.5 text-right tabular-nums last:pr-4 sm:px-3 ${counts[status] ? "" : "text-muted"}`}>
          {counts[status]}
        </td>
      ))}
    </>
  );
  // On a phone the total sits under the name, where there is room for it.
  const phoneTotal = (counts: Record<Status, number>) => (
    <span className="block text-xs font-normal text-muted sm:hidden">{sum(counts)} in total</span>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 md:px-8 md:py-10">
      <div>
        <h1 className="text-xl font-semibold">Team status</h1>
        <p className="mt-1 text-sm text-muted">Issues assigned to each person, across every project. Choose a name to see them.</p>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-raised">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-xs text-muted">
              <th scope="col" className="px-4 py-2.5 text-left font-medium">
                Person
              </th>
              <th scope="col" className="hidden px-3 py-2.5 text-right font-medium sm:table-cell">
                Total
              </th>
              {STATUSES.map((status) => (
                <th key={status} scope="col" className="px-1.5 py-2.5 text-right font-medium last:pr-4 sm:px-3">
                  <span className="flex items-center justify-end gap-1.5 sm:whitespace-nowrap">
                    <span className="hidden sm:inline">
                      <StatusDot status={status} />
                    </span>
                    {HEADING[status]}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {people.map(({ person, left, counts }) => (
              <tr key={person.id} className="hover:bg-hover">
                <th scope="row" className="p-0 text-left font-medium">
                  <Link href={`/status/${person.id}`} className="flex items-center gap-2.5 px-4 py-2.5 hover:underline">
                    <span className="hidden sm:inline-flex">
                      <Avatar person={person} />
                    </span>
                    <span className="wrap-anywhere">
                      {person.name ?? person.handle}
                      {left && <span className="font-normal text-muted"> (left)</span>}
                      {phoneTotal(counts)}
                    </span>
                  </Link>
                </th>
                {cells(counts)}
              </tr>
            ))}
            <tr className="hover:bg-hover">
              <th scope="row" className="p-0 text-left font-medium">
                <Link href="/status/unassigned" className="flex items-center gap-2.5 px-4 py-2.5 hover:underline">
                  <span className="hidden sm:inline-flex">
                    <Avatar person={null} />
                  </span>
                  <span>
                    Unassigned
                    {phoneTotal(unassigned.counts)}
                  </span>
                </Link>
              </th>
              {cells(unassigned.counts)}
            </tr>
          </tbody>
          <tfoot>
            <tr className="border-t font-semibold">
              <th scope="row" className="px-4 py-2.5 text-left">
                Total
                {phoneTotal(totals)}
              </th>
              {cells(totals)}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-sm text-muted">Open issues in archived projects are left out.</p>
    </div>
  );
}
