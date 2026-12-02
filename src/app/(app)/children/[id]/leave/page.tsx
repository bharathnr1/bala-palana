import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { LeaveForm } from "@/features/alumni/leave-form";
import { todayISO } from "@/lib/dates";
import { strings } from "@/lib/strings";
import { markChildAlumna } from "@/server/alumni/actions";
import { requireScreen } from "@/server/auth/guards";
import { getChild } from "@/server/children/queries";

export const metadata: Metadata = { title: strings.children.leave.title };

/**
 * Mark a child as alumna or withdrawn (M8-04, D5). The same record keeps her
 * journey; only the stage, the leaving date, the reason and her own contact
 * details change.
 */
export default async function LeaveChildPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireScreen("alumni.write");
  const { id } = await params;

  const profile = await getChild(user, id);
  if (!profile) notFound();

  return (
    <>
      <PageHeader title={strings.children.leave.title} description={profile.fullName} />
      <p className="text-muted-foreground mb-6 text-sm">{strings.children.leave.hint}</p>
      <LeaveForm
        action={markChildAlumna}
        cancelHref={`/children/${profile.id}`}
        values={{
          id: profile.id,
          stage: profile.stage === "withdrawn" ? "withdrawn" : "alumna",
          leftOn: profile.leftOn ?? todayISO(),
          reason: profile.leftReason ?? "",
          ownPhone: profile.ownPhone ?? "",
          ownEmail: profile.ownEmail ?? "",
        }}
      />
    </>
  );
}
