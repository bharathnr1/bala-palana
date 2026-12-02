import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { LogInteractionForm } from "@/features/alumni/log-interaction-form";
import { formatDate, formatDateTimeIST } from "@/lib/dates";
import { strings } from "@/lib/strings";
import { logAlumniInteraction } from "@/server/alumni/actions";
import { alumniContactModes, listAlumni } from "@/server/alumni/queries";
import { requireScreen } from "@/server/auth/guards";

export const metadata: Metadata = { title: strings.alumni.title };

/**
 * Alumni (M8-04, 04-ui-spec § Alumni): every alumna or withdrawn student with
 * her own contact details and the last interaction, plus a form to log the
 * next one.
 */
export default async function AlumniPage() {
  const user = await requireScreen("alumni.write");
  const [rows, modes] = await Promise.all([listAlumni(user), alumniContactModes(user)]);

  return (
    <>
      <PageHeader title={strings.alumni.title} description={strings.alumni.hint} />

      {rows.length === 0 ? (
        <EmptyState title={strings.alumni.empty} />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.id} className="border-border rounded-xl border p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link
                  href={`/children/${row.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {row.fullName}
                </Link>
                <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
                  {strings.children.stage[row.stage]}
                </span>
              </div>

              <dl className="text-muted-foreground mt-2 grid gap-1 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs">{strings.alumni.leftOn}</dt>
                  <dd className="text-foreground">
                    {row.leftOn ? formatDate(row.leftOn) : "—"}
                    {row.leftReason ? ` · ${row.leftReason}` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs">{strings.alumni.ownPhone}</dt>
                  <dd className="text-foreground">{row.ownPhone ?? strings.alumni.noContact}</dd>
                </div>
                <div>
                  <dt className="text-xs">{strings.alumni.ownEmail}</dt>
                  <dd className="text-foreground">{row.ownEmail ?? strings.alumni.noContact}</dd>
                </div>
                <div>
                  <dt className="text-xs">{strings.alumni.lastInteraction}</dt>
                  <dd className="text-foreground">
                    {row.lastInteraction
                      ? [
                          formatDateTimeIST(row.lastInteraction.occurredAt),
                          row.lastInteraction.modeLabel,
                          row.lastInteraction.note,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : strings.alumni.never}
                  </dd>
                </div>
              </dl>

              <LogInteractionForm action={logAlumniInteraction} childId={row.id} modes={modes} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
