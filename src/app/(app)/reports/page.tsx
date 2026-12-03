import type { Metadata } from "next";
import { AppLink as Link } from "@/components/app-link";

import { PageHeader } from "@/components/page-header";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";

export const metadata: Metadata = { title: strings.nav.reports };

/**
 * The report index (design § 7). Every report is a card; the pickers and the
 * print/CSV controls live on the report pages themselves.
 */
export default async function ReportsPage() {
  await requireScreen("report.read");

  const cards = [
    {
      href: "/reports/child",
      title: strings.reports.childJourney.title,
      hint: strings.reports.childJourney.hint,
    },
    {
      href: "/reports/trends",
      title: strings.reports.trends.title,
      hint: strings.reports.trends.hint,
    },
    {
      href: "/reports/achievements",
      title: strings.reports.achievements.title,
      hint: strings.reports.achievements.hint,
    },
    {
      href: "/reports/admissions",
      title: strings.reports.admissions.title,
      hint: strings.reports.admissions.hint,
    },
    {
      href: "/reports/grade-summary",
      title: strings.reports.gradeSummary.title,
      hint: strings.reports.gradeSummary.hint,
    },
  ];

  return (
    <>
      <PageHeader title={strings.reports.title} />

      <ul className="space-y-2">
        {cards.map((card) => (
          <li key={card.href}>
            <Link
              href={card.href}
              className="border-border hover:bg-muted block rounded-xl border p-4"
            >
              <span className="block font-medium">{card.title}</span>
              <span className="text-muted-foreground block text-sm">{card.hint}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
