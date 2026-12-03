import type { Metadata } from "next";
import { AppLink as Link } from "@/components/app-link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import { listChildren } from "@/server/children/queries";

export const metadata: Metadata = { title: strings.reports.childJourney.title };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The child journey report's chooser (M8-01). The report itself lives behind
 * the child profile, so this page is the reports index's way in: search a name
 * and open the child's report.
 */
export default async function ChildJourneyChooserPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("report.read");
  const query = first((await searchParams).q)?.trim();
  const { rows } = await listChildren(user, { search: query });

  return (
    <>
      <PageHeader
        title={strings.reports.childJourney.title}
        description={strings.reports.childJourney.chooseHint}
      />

      <form method="get" className="mb-6 flex gap-2">
        <input
          type="search"
          name="q"
          defaultValue={query}
          aria-label={strings.reports.childJourney.searchPlaceholder}
          placeholder={strings.reports.childJourney.searchPlaceholder}
          className="border-input bg-background h-11 w-full rounded-lg border px-3"
        />
        <Button type="submit" className="h-11">
          {strings.reports.childJourney.search}
        </Button>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={strings.reports.childJourney.noMatches} />
      ) : (
        <ul className="border-border divide-border divide-y rounded-xl border">
          {rows.map((row) => {
            const subtitle = [row.gradeLabel, row.groupLabel].filter(Boolean).join(" · ");
            return (
              <li key={row.id}>
                <Link
                  href={`/reports/child/${row.id}`}
                  className="hover:bg-muted flex min-h-11 items-center justify-between gap-3 px-4 py-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{row.fullName}</span>
                    <span className="text-muted-foreground block truncate text-sm">
                      {subtitle || strings.children.stage[row.stage]}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-muted-foreground">
                    →
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-6">
        <Link href="/reports" className="text-sm underline-offset-4 hover:underline">
          {strings.reports.childJourney.back}
        </Link>
      </p>
    </>
  );
}
