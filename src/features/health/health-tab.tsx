import { AppLink as Link } from "@/components/app-link";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/empty-state";
import { EntryCard } from "@/features/entries/entry-card";
import { formatDateTimeIST } from "@/lib/dates";
import { strings } from "@/lib/strings";
import type { EntryListItem } from "@/server/entries/queries";
import type { HealthProfileView } from "@/server/health/queries";

import { HealthForm } from "./health-form";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-border flex flex-wrap justify-between gap-2 border-b py-2 last:border-0">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function value(text: string | null): string {
  return text?.trim() || strings.health.noValue;
}

/**
 * The Health tab (M6-01): the profile, editable by `health.write` holders, and
 * the child's health notes. Only roles with `restricted.read` can reach it.
 */
export function HealthTab({
  childId,
  profile,
  entries,
  hasMore,
  canWrite,
}: {
  childId: string;
  profile: HealthProfileView | null;
  entries: EntryListItem[];
  hasMore: boolean;
  canWrite: boolean;
}) {
  const last = entries[entries.length - 1];
  return (
    <div className="space-y-8">
      <section aria-labelledby="health-profile">
        <h2 id="health-profile" className="mb-3 text-sm font-semibold">
          {strings.children.tabs.health}
        </h2>

        {profile ? (
          <>
            <dl className="border-border rounded-xl border p-4">
              <Row label={strings.health.bloodGroup}>{value(profile.bloodGroup)}</Row>
              <Row label={strings.health.medicalAlerts}>{value(profile.medicalAlerts)}</Row>
              <Row label={strings.health.allergies}>{value(profile.allergies)}</Row>
              <Row label={strings.health.conditions}>{value(profile.conditions)}</Row>
              <Row label={strings.health.emergencyNotes}>{value(profile.emergencyNotes)}</Row>
            </dl>
            {profile.updatedAt && profile.updatedByName ? (
              <p className="text-muted-foreground mt-2 text-xs">
                {strings.health.updated(
                  profile.updatedByName,
                  formatDateTimeIST(profile.updatedAt),
                )}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-muted-foreground text-sm">{strings.health.neverUpdated}</p>
        )}

        {canWrite ? (
          <div className="mt-6">
            <HealthForm childId={childId} values={profile} />
          </div>
        ) : null}
      </section>

      <section aria-labelledby="health-entries">
        <h2 id="health-entries" className="mb-3 text-sm font-semibold">
          {strings.health.entriesTitle}
        </h2>
        {entries.length === 0 ? (
          <EmptyState title={strings.health.noEntries} />
        ) : (
          <ul className="space-y-3">
            {entries.map((entry) => (
              <EntryCard
                key={entry.id}
                entry={entry}
                href={`/children/${childId}?tab=health&entry=${entry.id}`}
              />
            ))}
          </ul>
        )}
        {hasMore && last ? (
          <p className="mt-3">
            <Link
              href={`/children/${childId}?tab=health&before=${encodeURIComponent(
                last.occurredAt.toISOString(),
              )}&beforeId=${last.id}`}
              className="text-primary text-sm underline-offset-4 hover:underline"
            >
              {strings.entries.timeline.showEarlier}
            </Link>
          </p>
        ) : null}
      </section>
    </div>
  );
}
