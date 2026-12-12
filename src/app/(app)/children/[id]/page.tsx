import type { Metadata } from "next";
import { AppLink as Link } from "@/components/app-link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { ChildAvatar } from "@/components/child-avatar";
import { EmptyState } from "@/components/empty-state";
import { MedicalAlertBanner } from "@/components/medical-alert-banner";
import { Button } from "@/components/ui/button";
import { AcademicsTab } from "@/features/academics/academics-tab";
import { AdmissionTab } from "@/features/admissions/admission-tab";
import { DocumentsTab } from "@/features/documents/documents-tab";
import { EntrySheet } from "@/features/entries/entry-sheet";
import { FamilyTab } from "@/features/family/family-tab";
import { FeesTab } from "@/features/fees/fees-tab";
import { HealthTab } from "@/features/health/health-tab";
import { JourneyTimeline } from "@/features/entries/journey-timeline";
import { ResponsibilitiesPanel } from "@/features/duties/responsibilities-panel";
import { SkillsTab } from "@/features/skills/skills-tab";
import { RememberView } from "@/features/children/remember-view";
import { groupAssessmentsByYear } from "@/lib/academic-progress";
import { shiftAcademicYear } from "@/lib/academic-year";
import { can } from "@/lib/permissions";
import { withinSelfDeleteWindow } from "@/lib/entry-rules";
import { strings } from "@/lib/strings";
import { childSubjectConcerns, listChildAssessments } from "@/server/academics/queries";
import { getAdmissionForChild } from "@/server/admissions/queries";
import { requireScreen } from "@/server/auth/guards";
import { childLookups, currentAcademicYear, getChild } from "@/server/children/queries";
import { childDutyCounts, childDutyHistory, childResponsibilities } from "@/server/duties/profile";
import { categoryAllowsFollowUp } from "@/server/entries/categories";
import { entryCategories } from "@/server/entries/lookups";
import { getEntryWithThread, listEntriesForChild } from "@/server/entries/queries";
import { listChildTimeline } from "@/server/entries/timeline";
import { documentKinds, listChildDocuments, signChildPhoto } from "@/server/documents/queries";
import { getFamily } from "@/server/family/queries";
import { listChildFees, paymentModes } from "@/server/fees/queries";
import { getHealthProfile } from "@/server/health/queries";
import { listAchievements, skillAreas } from "@/server/skills/queries";
import { preferences } from "@/server/settings/queries";

type TabKey = keyof typeof strings.children.tabs;

export const metadata: Metadata = { title: strings.children.profile };

/** Tabs the role can't open are hidden (04-ui-spec § Child profile). */
const TABS: readonly { key: TabKey; action: Parameters<typeof can>[1] }[] = [
  { key: "journey", action: "child.read" },
  { key: "academics", action: "assessment.read" },
  { key: "skills", action: "child.read" },
  { key: "responsibilities", action: "duty.read" },
  { key: "health", action: "restricted.read" },
  { key: "family", action: "child.read" },
  // Viewing documents needs only `child.read` (the query still filters
  // restricted rows); `document.upload` gates the upload form inside the tab,
  // so a viewer without it — management — can still read (M6-02).
  { key: "documents", action: "child.read" },
  { key: "fees", action: "fee.read" },
  { key: "admission", action: "admission.read" },
];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The journey filter chips share the ChipGroup look without being buttons. */
function chipClass(isActive: boolean): string {
  return isActive
    ? "inline-flex min-h-11 items-center rounded-full border border-primary bg-primary px-3 text-sm text-primary-foreground"
    : "inline-flex min-h-11 items-center rounded-full border border-border px-3 text-sm hover:bg-muted";
}

/** Child profile shell (04-ui-spec § Child profile). The tabs fill in later. */
export default async function ChildProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("child.read");
  const { id } = await params;
  const {
    tab,
    category,
    year,
    before: beforeParam,
    beforeId: beforeIdParam,
    entry: entryParam,
  } = await searchParams;

  const tabs = TABS.filter((entry) => can(user, entry.action));
  const requested = first(tab);
  const active = tabs.find((entry) => entry.key === requested) ?? tabs[0];
  const isJourney = active?.key === "journey";

  // The profile carries the medical alert and photo path, and the categories
  // are independent of it, so the first render step is one parallel batch.
  const [profile, categories] = await Promise.all([
    getChild(user, id),
    isJourney ? entryCategories(user) : Promise.resolve([]),
  ]);
  if (!profile) notFound();

  // Resolve the chip before the query: a category the reader cannot see falls
  // back to "All" in the list as well, so the chip and the rows never disagree.
  const activeCategory = categories.find((row) => row.key === first(category));

  // `?entry=<id>` opens the sheet over whichever tab is showing (M2-04).
  const entryId = first(entryParam);
  const [photoUrl, thread] = await Promise.all([
    signChildPhoto(user, profile.photo),
    entryId ? getEntryWithThread(user, entryId).catch(() => null) : Promise.resolve(null),
  ]);
  if (thread && thread.entry.childId !== profile.id) notFound();

  // Safety-critical and visible to every adult (D13); the profile query
  // selects this field alone, so the rest of the health row stays server-side.
  const medicalAlerts = profile.medicalAlerts;

  const journeyData = isJourney
    ? await Promise.all([
        preferences(),
        listChildTimeline(user, id, { categoryKey: activeCategory?.key }),
      ])
    : null;
  const settings = journeyData?.[0] ?? null;
  const timeline = journeyData?.[1] ?? null;

  // The Academics tab (M4-03): every year's marks and the open concerns.
  const isAcademics = active?.key === "academics";
  const academicsData = isAcademics
    ? await Promise.all([listChildAssessments(user, id), childSubjectConcerns(user, id)])
    : null;
  const assessmentYears = academicsData ? groupAssessmentsByYear(academicsData[0]) : [];
  const concerns = academicsData?.[1] ?? [];

  // The Responsibilities tab (M3-05): roles, duty totals for one academic
  // year, and the cycle-by-cycle history.
  const isResponsibilities = active?.key === "responsibilities";
  const yearParam = first(year);
  const requestedYear = yearParam && /^\d{4}-\d{2}$/.test(yearParam) ? yearParam : null;
  const responsibilitiesData = isResponsibilities
    ? await Promise.all([
        childResponsibilities(user, id),
        childDutyHistory(user, id),
        childDutyCounts(user, id, requestedYear ?? undefined),
        currentAcademicYear(),
      ])
    : null;
  const roles = responsibilitiesData?.[0] ?? [];
  const dutyHistory = responsibilitiesData?.[1] ?? [];
  const dutyCounts = responsibilitiesData?.[2] ?? [];
  const currentYear = responsibilitiesData?.[3] ?? null;
  const countsYear = requestedYear ?? currentYear ?? "";
  const yearOptions = currentYear
    ? [0, -1, -2].map((by) => shiftAcademicYear(currentYear, by))
    : [];

  // The Admission tab (M5-03): the enquiry and its history, still attached to
  // the same child after conversion (D5).
  const isAdmission = active?.key === "admission";
  const admission = isAdmission ? await getAdmissionForChild(user, id) : null;

  // One `before`/`beforeId` cursor serves the Health and Documents lists
  // (M6-01, M6-02).
  const beforeRaw = first(beforeParam);
  const parsedBefore = beforeRaw ? new Date(beforeRaw) : undefined;
  const before = parsedBefore && !Number.isNaN(parsedBefore.getTime()) ? parsedBefore : undefined;
  // Health pages through entries written in one transaction, which share
  // `occurred_at`; the id breaks the tie (M2-01).
  const beforeIdRaw = first(beforeIdParam);
  const parsedBeforeId = beforeIdRaw ? z.uuid().safeParse(beforeIdRaw) : null;
  const beforeId = parsedBeforeId?.success ? parsedBeforeId.data : undefined;

  // The Health tab (M6-01): the full profile and the child's health notes,
  // both behind `restricted.read`.
  const isHealth = active?.key === "health";
  const healthData = isHealth
    ? await Promise.all([
        getHealthProfile(user, id),
        listEntriesForChild(user, id, { categoryKey: "health", before, beforeId }),
      ])
    : null;

  // The Documents tab (M6-02): the list already drops restricted rows the
  // reader may not see; the kind list drops the kinds they may not upload.
  const isDocuments = active?.key === "documents";
  const documentsData = isDocuments
    ? await Promise.all([
        listChildDocuments(user, id, { before, beforeId }),
        documentKinds(user),
      ])
    : null;

  // The Family tab (M6-03): guardians (shared with siblings), siblings and
  // the education history. Every reader sees it; only `child.write` edits it.
  const isFamily = active?.key === "family";
  const familyData = isFamily ? await Promise.all([getFamily(user, id), childLookups()]) : null;

  // The Skills & achievements tab (M6-04): areas come from `v_achievements`,
  // the achievement entries bring the level, result and certificate.
  const isSkills = active?.key === "skills";
  const skillsData = isSkills
    ? await Promise.all([skillAreas(user, id), listAchievements(user, id, { before, beforeId })])
    : null;

  // The Fees tab (M7-02): dues, payments and the balance for each year; the
  // form defaults to the current academic year.
  const isFees = active?.key === "fees";
  const feesData = isFees
    ? await Promise.all([listChildFees(user, id), paymentModes(user), currentAcademicYear()])
    : null;

  // The sheet returns to the tab it was opened from; the Journey tab keeps its
  // category chip, the Health tab its notes (M6-01).
  const backTab = active?.key ?? "journey";
  const backHref = `/children/${profile.id}?tab=${backTab}${
    backTab === "journey" && activeCategory ? `&category=${activeCategory.key}` : ""
  }`;
  const isAuthor = thread?.entry.authorId === user.id;
  const canEditEntry = thread
    ? can(user, "entry.edit_any") || (can(user, "entry.edit_own") && isAuthor)
    : false;
  const canDeleteEntry = thread
    ? can(user, "entry.delete_any") ||
      (can(user, "entry.edit_own") && isAuthor && withinSelfDeleteWindow(thread.entry.createdAt))
    : false;
  const canCreateEntry = can(user, "entry.create");
  const canAddFollowUp =
    canCreateEntry && thread ? categoryAllowsFollowUp(thread.entry.categoryKey) : false;

  const subtitle = profile.enrolment
    ? [profile.enrolment.gradeLabel, profile.enrolment.groupLabel].filter(Boolean).join(" · ")
    : "";

  return (
    <>
      <RememberView id={profile.id} name={profile.fullName} />

      <header className="mb-6 flex flex-wrap items-start gap-4 sm:flex-nowrap">
        <ChildAvatar name={profile.fullName} photoUrl={photoUrl} className="size-16 text-xl" />
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold">{profile.fullName}</h1>
          <p className="text-muted-foreground text-sm">
            {subtitle || strings.children.stage[profile.stage]}
            {profile.preferredName ? ` · ${profile.preferredName}` : ""}
          </p>
          <span className="bg-secondary text-secondary-foreground inline-block rounded-full px-2 py-0.5 text-xs">
            {strings.children.stage[profile.stage]}
          </span>
          {medicalAlerts ? <MedicalAlertBanner text={medicalAlerts} /> : null}
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {canCreateEntry ? (
            <Button asChild variant="outline" className="h-11">
              <Link href={`/observe?child=${profile.id}`}>{strings.children.observe}</Link>
            </Button>
          ) : null}
          {can(user, "alumni.write") &&
          profile.stage !== "alumna" &&
          profile.stage !== "withdrawn" ? (
            <Button asChild variant="outline" className="h-11">
              <Link href={`/children/${profile.id}/leave`}>{strings.children.leave.action}</Link>
            </Button>
          ) : null}
          <Button asChild variant="outline" className="h-11">
            <Link href={`/reports/child/${profile.id}`}>{strings.reports.childJourney.open}</Link>
          </Button>
          {can(user, "child.write") ? (
            <Button asChild className="h-11">
              <Link href={`/children/${profile.id}/edit`}>{strings.children.edit}</Link>
            </Button>
          ) : null}
        </div>
      </header>

      <nav aria-label={strings.children.profile}>
        <ul className="border-border flex gap-1 overflow-x-auto border-b">
          {tabs.map((entry) => {
            const isActive = entry.key === active?.key;
            return (
              <li key={entry.key} className="shrink-0">
                <Link
                  href={`/children/${profile.id}?tab=${entry.key}`}
                  aria-current={isActive ? "page" : undefined}
                  className={
                    isActive
                      ? "border-primary text-foreground -mb-px block border-b-2 px-3 py-3 text-sm font-medium"
                      : "text-muted-foreground hover:text-foreground block px-3 py-3 text-sm"
                  }
                >
                  {strings.children.tabs[entry.key]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <section className="pt-4">
        {isDocuments && documentsData ? (
          <DocumentsTab
            childId={profile.id}
            documents={documentsData[0].rows}
            hasMore={documentsData[0].hasMore}
            kinds={documentsData[1]}
            canUpload={can(user, "document.upload")}
            canSetPhoto={can(user, "child.write")}
            canDelete={can(user, "child.write")}
          />
        ) : isHealth && healthData ? (
          <HealthTab
            childId={profile.id}
            profile={healthData[0]}
            entries={healthData[1].rows}
            hasMore={healthData[1].hasMore}
            canWrite={can(user, "health.write")}
          />
        ) : isFamily && familyData ? (
          <FamilyTab
            childId={profile.id}
            family={familyData[0]}
            relations={familyData[1].relations}
            canWrite={can(user, "child.write")}
          />
        ) : isSkills && skillsData ? (
          <SkillsTab
            childId={profile.id}
            skills={skillsData[0]}
            achievements={skillsData[1].rows}
            hasMore={skillsData[1].hasMore}
          />
        ) : isFees && feesData ? (
          <FeesTab
            childId={profile.id}
            fees={feesData[0].fees}
            totals={feesData[0].totals}
            modes={feesData[1]}
            academicYear={feesData[2]}
            canWrite={can(user, "fee.write")}
          />
        ) : isAcademics ? (
          <AcademicsTab years={assessmentYears} concerns={concerns} />
        ) : isAdmission ? (
          admission ? (
            <AdmissionTab admission={admission} />
          ) : (
            <EmptyState title={strings.admissions.tab.empty} />
          )
        ) : isResponsibilities ? (
          <ResponsibilitiesPanel
            childId={profile.id}
            roles={roles}
            counts={dutyCounts}
            history={dutyHistory}
            year={countsYear}
            years={yearOptions}
          />
        ) : isJourney && settings && timeline ? (
          <div className="space-y-4">
            <nav aria-label={strings.entries.timeline.filterLabel}>
              <ul className="flex gap-2 overflow-x-auto pb-1">
                <li className="shrink-0">
                  <Link
                    href={`/children/${profile.id}?tab=journey`}
                    aria-current={activeCategory ? undefined : "page"}
                    className={chipClass(!activeCategory)}
                  >
                    {strings.entries.timeline.all}
                  </Link>
                </li>
                {categories.map((row) => {
                  const isActive = activeCategory?.key === row.key;
                  return (
                    <li key={row.id} className="shrink-0">
                      <Link
                        href={`/children/${profile.id}?tab=journey&category=${row.key}`}
                        aria-current={isActive ? "page" : undefined}
                        className={chipClass(isActive)}
                      >
                        {row.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>

            {timeline.events.length === 0 ? (
              <EmptyState
                title={
                  activeCategory
                    ? strings.entries.timeline.emptyFiltered
                    : strings.entries.timeline.empty
                }
              />
            ) : (
              <JourneyTimeline
                // A filter change is a new list; the key reseeds its state.
                key={activeCategory?.key ?? "all"}
                childId={profile.id}
                events={timeline.events}
                hasMore={timeline.hasMore}
                categoryKey={activeCategory?.key}
                startMonth={settings.academicYearStartMonth}
              />
            )}
          </div>
        ) : active ? (
          <EmptyState title={strings.children.tabEmpty[active.key]} />
        ) : null}
      </section>

      {thread ? (
        <EntrySheet
          thread={thread}
          backHref={backHref}
          canEdit={canEditEntry}
          canDelete={canDeleteEntry}
          canClose={can(user, "entry.close_follow_up")}
          canCreate={canCreateEntry}
          canAddFollowUp={canAddFollowUp}
        />
      ) : null}
    </>
  );
}
