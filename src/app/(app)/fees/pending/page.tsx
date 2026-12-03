import type { Metadata } from "next";
import { AppLink as Link } from "@/components/app-link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { formatDateOrDash } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import { PENDING_DUES_LIMIT, pendingDues } from "@/server/fees/queries";

export const metadata: Metadata = { title: strings.fees.pending.title };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function chipClass(isActive: boolean): string {
  return isActive
    ? "inline-flex min-h-11 items-center rounded-full border border-primary bg-primary px-3 text-sm text-primary-foreground"
    : "inline-flex min-h-11 items-center rounded-full border border-border px-3 text-sm hover:bg-muted";
}

/** The pending-dues screen (M7-02, 04-ui-spec § Fees): balance first, then date. */
export default async function PendingFeesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("fee.read");
  const { overdue } = await searchParams;
  const overdueOnly = first(overdue) === "1";

  const rows = await pendingDues(user, { overdueOnly });
  const total = rows.reduce((sum, row) => sum + row.balancePaise, 0);

  return (
    <>
      <PageHeader
        title={strings.fees.pending.title}
        description={strings.fees.pending.description}
      />

      <nav aria-label={strings.fees.pending.title} className="mb-4">
        <ul className="flex flex-wrap gap-2">
          <li>
            <Link
              href="/fees/pending"
              aria-current={overdueOnly ? undefined : "page"}
              className={chipClass(!overdueOnly)}
            >
              {strings.fees.pending.all}
            </Link>
          </li>
          <li>
            <Link
              href="/fees/pending?overdue=1"
              aria-current={overdueOnly ? "page" : undefined}
              className={chipClass(overdueOnly)}
            >
              {strings.fees.pending.overdue}
            </Link>
          </li>
        </ul>
      </nav>

      {rows.length === 0 ? (
        <EmptyState
          title={strings.fees.pending.emptyTitle}
          description={
            overdueOnly ? strings.fees.pending.emptyOverdue : strings.fees.pending.emptyBody
          }
        />
      ) : (
        <>
          <p className="text-muted-foreground mb-3 text-sm">
            {strings.fees.pending.total(formatINR(total))}
          </p>
          <ul className="space-y-3">
            {rows.map((row) => (
              <li key={row.feeId} className="border-border rounded-xl border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/children/${row.childId}?tab=fees`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {row.childName}
                    </Link>
                    <p className="text-muted-foreground text-xs">
                      {row.description} · {row.academicYear}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">{formatINR(row.balancePaise)}</p>
                    <p className="text-muted-foreground text-xs">
                      {strings.fees.pending.dueOn}: {formatDateOrDash(row.dueOn)}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {rows.length === PENDING_DUES_LIMIT ? (
            <p className="text-muted-foreground mt-3 text-xs">
              {strings.fees.pending.capped(rows.length)}
            </p>
          ) : null}
        </>
      )}
    </>
  );
}
