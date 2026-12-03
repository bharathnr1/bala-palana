import type { Metadata } from "next";
import { AppLink as Link } from "@/components/app-link";
import { notFound } from "next/navigation";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { JourneyTrendChart } from "@/features/reports/journey-trend-chart";
import { PrintButton } from "@/features/reports/print-button";
import { formatDate, formatDateIST, formatDateOrDash } from "@/lib/dates";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import { childJourneyReport } from "@/server/reports/journey";

export const metadata: Metadata = { title: strings.reports.childJourney.title };

function sectionHeading(id: string, text: string) {
  return (
    <h3 id={id} className="mb-1 text-sm font-semibold">
      {text}
    </h3>
  );
}

/**
 * The child journey report (M8-01, design § 7): the child's whole journey by
 * academic year, with an A4 print layout. It reads the same data the profile
 * tabs do, so a role without `restricted.read` simply never receives the
 * restricted rows (D13).
 */
export default async function ChildJourneyReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireScreen("child.read");
  const { id } = await params;

  const report = await childJourneyReport(user, id);
  if (!report) notFound();

  const { profile, years, openConcerns, openFollowUps } = report;
  const s = strings.reports.childJourney;

  // Chronological, so the trend reads left to right.
  const trend = years
    .flatMap((row) =>
      row.assessments.avgPct === null
        ? []
        : [{ year: row.academicYear, pct: row.assessments.avgPct }],
    )
    .reverse();

  const hasOpenItems = openConcerns.length > 0 || openFollowUps.length > 0;
  const hasJourney = years.some(
    (row) =>
      row.enrolment !== null ||
      row.assessments.count > 0 ||
      row.achievements.length > 0 ||
      row.roles.length > 0 ||
      row.duties.length > 0,
  );

  const meta = [
    strings.children.stage[profile.stage],
    profile.joinedOn ? `${s.labels.joined}: ${formatDate(profile.joinedOn)}` : null,
    profile.leftOn ? `${s.labels.left}: ${formatDate(profile.leftOn)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title={s.title}
          description={profile.fullName}
          actions={
            <div className="flex gap-2">
              <Button asChild variant="outline" className="h-11">
                <Link href={`/children/${profile.id}`}>{strings.children.profile}</Link>
              </Button>
              <PrintButton />
            </div>
          }
        />
      </div>

      <article className="space-y-6">
        <header className="border-border space-y-1 border-b pb-4">
          <h1 className="text-2xl font-semibold">{profile.fullName}</h1>
          <p className="text-muted-foreground text-sm">{meta}</p>
          <p className="text-muted-foreground text-sm">{s.hint}</p>
        </header>

        {!hasJourney && !hasOpenItems ? (
          <EmptyState title={s.empty} />
        ) : (
          <>
            {trend.length > 0 ? (
              <section aria-labelledby="journey-chart" className="print:break-inside-avoid">
                <h2 id="journey-chart" className="mb-2 text-lg font-semibold">
                  {s.chart}
                </h2>
                <JourneyTrendChart rows={trend} />
              </section>
            ) : null}

            {years.map((year) => {
              const enrolmentLine = year.enrolment
                ? [year.enrolment.gradeLabel, year.enrolment.groupLabel].filter(Boolean).join(" · ")
                : "";
              const dutyTotal = year.duties.reduce((sum, row) => sum + row.cyclesServed, 0);
              const assessmentsId = `assessments-${year.academicYear}`;
              const achievementsId = `achievements-${year.academicYear}`;
              const rolesId = `roles-${year.academicYear}`;
              const dutiesId = `duties-${year.academicYear}`;

              return (
                <section
                  key={year.academicYear}
                  aria-labelledby={`year-${year.academicYear}`}
                  className="border-border space-y-3 border-t pt-4 print:break-inside-avoid"
                >
                  <h2 id={`year-${year.academicYear}`} className="text-lg font-semibold">
                    {s.yearHeading(year.academicYear)}
                  </h2>

                  <p className="text-sm">
                    <span className="font-medium">{s.sections.enrolment}:</span>{" "}
                    {enrolmentLine || s.labels.none}
                    {year.enrolment?.outsideSchool
                      ? ` · ${s.labels.outsideSchool}: ${year.enrolment.outsideSchool}`
                      : ""}
                  </p>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      {sectionHeading(
                        assessmentsId,
                        year.assessments.avgPct === null
                          ? s.sections.assessments
                          : `${s.sections.assessments} · ${s.labels.overall}: ${year.assessments.avgPct}%`,
                      )}
                      {year.assessments.terms.length === 0 ? (
                        <p className="text-muted-foreground text-sm">{s.labels.none}</p>
                      ) : (
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="bg-muted/50">
                              <th scope="col" className="px-2 py-1 text-left font-medium">
                                {s.labels.term}
                              </th>
                              <th scope="col" className="px-2 py-1 text-right font-medium">
                                {s.labels.average}
                              </th>
                              <th scope="col" className="px-2 py-1 text-right font-medium">
                                {s.labels.assessments}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {year.assessments.terms.map((term) => (
                              <tr key={term.termKey} className="border-border border-t">
                                <td className="px-2 py-1">{term.termLabel}</td>
                                <td className="px-2 py-1 text-right">{term.avgPct}%</td>
                                <td className="text-muted-foreground px-2 py-1 text-right">
                                  {term.count}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>

                    <div>
                      {sectionHeading(achievementsId, s.sections.achievements)}
                      {year.achievements.length === 0 ? (
                        <p className="text-muted-foreground text-sm">{s.labels.none}</p>
                      ) : (
                        <ul className="space-y-1 text-sm">
                          {year.achievements.map((row) => {
                            const detail = [row.levelLabel, row.resultLabel]
                              .filter(Boolean)
                              .join(" · ");
                            return (
                              <li key={row.id} className="flex justify-between gap-2">
                                <span className="min-w-0">{row.event ?? row.note ?? "—"}</span>
                                <span className="text-muted-foreground shrink-0 text-xs">
                                  {detail ? `${detail} · ` : ""}
                                  {formatDateIST(row.occurredAt)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>

                    <div>
                      {sectionHeading(rolesId, s.sections.roles)}
                      {year.roles.length === 0 ? (
                        <p className="text-muted-foreground text-sm">{s.labels.none}</p>
                      ) : (
                        <ul className="space-y-1 text-sm">
                          {year.roles.map((role) => (
                            <li key={role.entryId} className="flex justify-between gap-2">
                              <span className="min-w-0">
                                {role.title}
                                {role.isCurrent ? ` · ${s.labels.present}` : ""}
                              </span>
                              <span className="text-muted-foreground shrink-0 text-xs">
                                {role.fromOn ? s.labels.since(formatDate(role.fromOn)) : ""}
                                {role.toOn ? ` – ${formatDateOrDash(role.toOn)}` : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div>
                      {sectionHeading(
                        dutiesId,
                        dutyTotal === 0
                          ? s.sections.duties
                          : `${s.sections.duties} · ${s.labels.cycles(dutyTotal)}`,
                      )}
                      {year.duties.length === 0 ? (
                        <p className="text-muted-foreground text-sm">{s.labels.none}</p>
                      ) : (
                        <ul className="space-y-1 text-sm">
                          {year.duties.map((duty) => (
                            <li key={duty.dutyLabel} className="flex justify-between gap-2">
                              <span className="min-w-0">{duty.dutyLabel}</span>
                              <span className="text-muted-foreground shrink-0 text-xs">
                                {s.labels.cycles(duty.cyclesServed)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}

            <section
              aria-labelledby="journey-open-items"
              className="border-border space-y-3 border-t pt-4 print:break-inside-avoid"
            >
              <h2 id="journey-open-items" className="text-lg font-semibold">
                {s.sections.openItems}
              </h2>

              {!hasOpenItems ? (
                <p className="text-muted-foreground text-sm">{s.labels.noOpenItems}</p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    {sectionHeading("journey-open-concerns", s.labels.openConcerns)}
                    {openConcerns.length === 0 ? (
                      <p className="text-muted-foreground text-sm">{s.labels.none}</p>
                    ) : (
                      <ul className="space-y-1 text-sm">
                        {openConcerns.map((concern) => (
                          <li
                            key={concern.subjectKey ?? "unassigned"}
                            className="flex justify-between gap-2"
                          >
                            <span className="min-w-0">{concern.subjectLabel ?? "—"}</span>
                            <span className="text-muted-foreground shrink-0 text-xs">
                              {concern.openCount}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    {sectionHeading("journey-open-follow-ups", s.labels.followUps)}
                    {openFollowUps.length === 0 ? (
                      <p className="text-muted-foreground text-sm">{s.labels.none}</p>
                    ) : (
                      <ul className="space-y-1 text-sm">
                        {openFollowUps.map((followUp, index) => (
                          <li
                            key={`${followUp.followUpOn}-${index}`}
                            className="flex justify-between gap-2"
                          >
                            <span className="min-w-0">
                              {followUp.categoryLabel}
                              {followUp.note ? ` · ${followUp.note}` : ""}
                            </span>
                            <span className="text-muted-foreground shrink-0 text-xs">
                              {s.labels.due(formatDate(followUp.followUpOn))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </article>
    </>
  );
}
