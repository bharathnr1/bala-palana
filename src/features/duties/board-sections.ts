import type { BoardTeam, DutyChoice } from "@/server/duties/queries";

export type BoardSection = {
  id: string;
  label: string;
  teams: BoardTeam[];
  /** Only an active duty can take a new team. */
  canAddTeam: boolean;
};

/**
 * The board's sections (M3-03): every active duty, even one with no teams,
 * then the teams whose duty was deactivated or never set. Those teams stay
 * visible under their own duty's label — history must not read "Unassigned"
 * just because Settings retired the duty — but the section cannot grow.
 */
export function boardSections(
  duties: readonly DutyChoice[],
  board: readonly BoardTeam[],
  unassignedLabel: string,
): BoardSection[] {
  const sections: BoardSection[] = duties.map((duty) => ({
    id: duty.id,
    label: duty.label,
    teams: board.filter((team) => team.dutyId === duty.id),
    canAddTeam: true,
  }));

  const strays = new Map<string, BoardSection>();
  for (const team of board) {
    if (duties.some((duty) => duty.id === team.dutyId)) continue;
    const id = team.dutyId ?? "unassigned";
    let section = strays.get(id);
    if (!section) {
      section = {
        id,
        label: team.dutyId ? team.dutyLabel || unassignedLabel : unassignedLabel,
        teams: [],
        canAddTeam: false,
      };
      strays.set(id, section);
    }
    section.teams.push(team);
  }

  return [...sections, ...strays.values()];
}
