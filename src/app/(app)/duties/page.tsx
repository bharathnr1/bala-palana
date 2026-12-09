import type { Metadata } from "next";

import { DutiesScreen } from "@/features/duties/duties-screen";
import { cyclePeriods, ensureWindow, periodsOverlap } from "@/lib/cycles";
import { todayISO } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { strings } from "@/lib/strings";
import { requireScreen } from "@/server/auth/guards";
import { listChildrenForPicker } from "@/server/children/queries";
import { ensureCycles } from "@/server/duties/cycles";
import { cycleForDate, dutyBoard, dutyChoices, listCycles } from "@/server/duties/queries";
import { preferences } from "@/server/settings/queries";

export const metadata: Metadata = { title: strings.nav.duties };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The duty board (M3-03). Opening it keeps the calendar filled for this month
 * and the next two (`ensureCycles`), which is why no scheduled job exists; a
 * teacher's read-only visit never writes.
 */
export default async function DutiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireScreen("duty.read");
  const params = await searchParams;
  const canWrite = can(user, "duty.write");
  const today = todayISO();

  const [cycles, settings] = await Promise.all([
    listCycles(user),
    canWrite ? preferences() : Promise.resolve(null),
  ]);

  // `listCycles` already has the whole calendar, so a filled window needs no
  // transaction. Opening `ensureCycles` unconditionally cost BEGIN, set_config,
  // a SELECT and COMMIT on every board view.
  let currentCycles = cycles;
  if (canWrite && settings) {
    const window = ensureWindow(today);
    const periods = cyclePeriods(settings.cycleRule, window.startOn, window.endOn);
    const hasMissing = periods.some(
      (period) => !cycles.some((row) => periodsOverlap(period, row)),
    );
    if (hasMissing) {
      await ensureCycles(user, settings.cycleRule, window.startOn, window.endOn);
      // Another coordinator may have filled the window between the read above
      // and the transaction; re-list even when this call inserted nothing.
      currentCycles = await listCycles(user);
    }
  }

  const requested = first(params.cycle);
  const selected =
    currentCycles.find((row) => row.id === requested) ?? cycleForDate(currentCycles, today);

  const [board, duties, picker] = await Promise.all([
    selected ? dutyBoard(user, selected.id) : Promise.resolve([]),
    dutyChoices(user),
    canWrite ? listChildrenForPicker(user) : Promise.resolve([]),
  ]);

  return (
    <DutiesScreen
      cycles={currentCycles}
      selected={selected ?? null}
      board={board}
      duties={duties}
      pickerChildren={picker.filter((row) => row.stage === "student")}
      canWrite={canWrite}
    />
  );
}
