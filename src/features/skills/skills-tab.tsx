import { AppLink as Link } from "@/components/app-link";

import { EmptyState } from "@/components/empty-state";
import { DocumentLink } from "@/features/documents/document-link";
import { formatDateTimeIST } from "@/lib/dates";
import { strings } from "@/lib/strings";
import type { AchievementRow, SkillAreaSummary } from "@/server/skills/queries";

/**
 * The Skills & achievements tab (M6-04): skills counted by area, and the
 * achievements recorded as entries, with level, result and a certificate
 * opened through a signed URL.
 */
export function SkillsTab({
  childId,
  skills,
  achievements,
  hasMore,
}: {
  childId: string;
  skills: SkillAreaSummary[];
  achievements: AchievementRow[];
  hasMore: boolean;
}) {
  const last = achievements[achievements.length - 1];

  return (
    <div className="space-y-8">
      <section aria-labelledby="skills-areas">
        <h2 id="skills-areas" className="mb-3 text-sm font-semibold">
          {strings.skills.title}
        </h2>
        {skills.length === 0 ? (
          <p className="text-muted-foreground text-sm">{strings.skills.noSkills}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {skills.map((row) => (
              <li
                key={row.area}
                className="border-border inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm"
              >
                <span>{row.area}</span>
                <span className="bg-secondary text-secondary-foreground rounded-full px-2 text-xs">
                  {strings.skills.entries(row.count)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="skills-achievements">
        <h2 id="skills-achievements" className="mb-3 text-sm font-semibold">
          {strings.skills.achievementsTitle}
        </h2>

        {achievements.length === 0 ? (
          <EmptyState title={strings.skills.noAchievements} />
        ) : (
          <ul className="space-y-3">
            {achievements.map((row) => (
              <li key={row.id} className="border-border space-y-2 rounded-xl border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{row.event?.trim() || strings.skills.noEvent}</p>
                  {row.levelLabel ? (
                    <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
                      {row.levelLabel}
                    </span>
                  ) : null}
                  {row.resultLabel ? (
                    <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-xs">
                      {row.resultLabel}
                    </span>
                  ) : null}
                </div>
                <p className="text-muted-foreground text-xs">{formatDateTimeIST(row.occurredAt)}</p>
                {row.note ? <p className="text-sm">{row.note}</p> : null}
                <div className="flex flex-wrap gap-2">
                  {row.certificateDocumentId ? (
                    <DocumentLink
                      id={row.certificateDocumentId}
                      label={strings.skills.certificate}
                    />
                  ) : null}
                  <Link
                    href={`/children/${childId}?tab=journey&entry=${row.id}`}
                    className="border-border hover:bg-muted inline-flex min-h-11 items-center rounded-lg border px-3 text-sm"
                  >
                    {strings.skills.openInJourney}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}

        {hasMore && last ? (
          <p className="mt-3">
            <Link
              href={`/children/${childId}?tab=skills&before=${encodeURIComponent(
                last.occurredAt.toISOString(),
              )}&beforeId=${last.id}`}
              className="text-primary text-sm underline-offset-4 hover:underline"
            >
              {strings.skills.showEarlier}
            </Link>
          </p>
        ) : null}
      </section>
    </div>
  );
}
