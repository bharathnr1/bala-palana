import { AppLink as Link } from "@/components/app-link";
import type { ReactNode } from "react";

import { ChildAvatar } from "@/components/child-avatar";
import { EmptyState } from "@/components/empty-state";
import { strings } from "@/lib/strings";
import type { FamilyView, GuardianRow } from "@/server/family/queries";

import { AddGuardian } from "./add-guardian";
import { EducationForm, EducationRemove } from "./education-form";
import { GuardianForm, type GuardianValues } from "./guardian-form";

type Option = { key: string; label: string };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-border flex flex-wrap justify-between gap-2 border-b py-1.5 last:border-0">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="max-w-full text-sm">{children}</dd>
    </div>
  );
}

function value(text: string | null): string {
  return text?.trim() || strings.family.notRecorded;
}

function guardianValues(row: GuardianRow): GuardianValues {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    altPhone: row.altPhone,
    email: row.email,
    address: row.address,
    occupation: row.occupation,
    skills: row.skills,
    interests: row.interests,
    sevaInvolvement: row.sevaInvolvement,
    notes: row.notes,
  };
}

function years(from: number | null, to: number | null): string {
  const parts = [from, to].filter((year): year is number => year != null);
  return parts.length ? parts.join(" – ") : strings.family.notRecorded;
}

/**
 * The Family tab (M6-03): guardians (the shared row siblings share), the
 * siblings derived from it, and the education history.
 */
export function FamilyTab({
  childId,
  family,
  relations,
  canWrite,
}: {
  childId: string;
  family: FamilyView;
  relations: Option[];
  canWrite: boolean;
}) {
  return (
    <div className="space-y-8">
      <section aria-labelledby="family-guardians">
        <h2 id="family-guardians" className="mb-3 text-sm font-semibold">
          {strings.family.guardians}
        </h2>

        {family.guardians.length === 0 ? (
          <p className="text-muted-foreground text-sm">{strings.family.noGuardians}</p>
        ) : (
          <ul className="space-y-4">
            {family.guardians.map((row) => (
              <li key={row.id} className="border-border space-y-3 rounded-xl border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{row.name}</p>
                  {row.relationLabel ? (
                    <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
                      {row.relationLabel}
                    </span>
                  ) : null}
                  {row.isPrimary ? (
                    <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-xs">
                      {strings.family.primary}
                    </span>
                  ) : null}
                </div>

                <dl>
                  <Row label={strings.family.fields.phone}>{value(row.phone)}</Row>
                  <Row label={strings.family.fields.altPhone}>{value(row.altPhone)}</Row>
                  <Row label={strings.family.fields.email}>{value(row.email)}</Row>
                  <Row label={strings.family.fields.occupation}>{value(row.occupation)}</Row>
                  <Row label={strings.family.fields.skills}>{value(row.skills)}</Row>
                  <Row label={strings.family.fields.interests}>{value(row.interests)}</Row>
                  <Row label={strings.family.fields.sevaInvolvement}>
                    {value(row.sevaInvolvement)}
                  </Row>
                  <Row label={strings.family.fields.address}>{value(row.address)}</Row>
                  <Row label={strings.family.fields.notes}>{value(row.notes)}</Row>
                </dl>

                {canWrite ? (
                  <details>
                    <summary className="text-primary cursor-pointer text-sm">
                      {strings.family.edit}
                    </summary>
                    <div className="mt-3">
                      <GuardianForm childId={childId} guardian={guardianValues(row)} />
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canWrite && relations.length > 0 ? (
          <div className="border-border mt-4 rounded-xl border p-4">
            <AddGuardian
              childId={childId}
              existingIds={family.guardians.map((row) => row.id)}
              relations={relations}
            />
          </div>
        ) : null}
      </section>

      <section aria-labelledby="family-siblings">
        <h2 id="family-siblings" className="mb-3 text-sm font-semibold">
          {strings.family.siblings}
        </h2>
        {family.siblings.length === 0 ? (
          <p className="text-muted-foreground text-sm">{strings.family.noSiblings}</p>
        ) : (
          <ul className="space-y-2">
            {family.siblings.map((row) => (
              <li key={row.id}>
                <Link
                  href={`/children/${row.id}`}
                  className="border-border hover:bg-muted/50 flex items-center gap-3 rounded-xl border p-3"
                >
                  <ChildAvatar name={row.fullName} className="size-8 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{row.fullName}</span>
                    <span className="text-muted-foreground block text-xs">
                      {[row.gradeLabel, strings.children.stage[row.stage]]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="family-education">
        <h2 id="family-education" className="mb-3 text-sm font-semibold">
          {strings.family.education}
        </h2>
        {family.education.length === 0 ? (
          <EmptyState title={strings.family.noEducation} />
        ) : (
          <ul className="space-y-3">
            {family.education.map((row) => (
              <li key={row.id} className="border-border space-y-2 rounded-xl border p-3">
                <p className="font-medium">{row.school}</p>
                <p className="text-muted-foreground text-xs">
                  {[
                    years(row.fromYear, row.toYear),
                    row.gradeReached ? `${strings.family.gradeReached}: ${row.gradeReached}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {row.note ? <p className="text-sm">{row.note}</p> : null}
                {canWrite ? <EducationRemove id={row.id} /> : null}
              </li>
            ))}
          </ul>
        )}

        {canWrite ? (
          <div className="border-border mt-4 rounded-xl border p-4">
            <EducationForm childId={childId} />
          </div>
        ) : null}
      </section>
    </div>
  );
}
