import { describe, expect, it } from "vitest";

import type { BoardTeam, DutyChoice } from "@/server/duties/queries";

import { boardSections } from "./board-sections";

function makeTeam(partial: Partial<BoardTeam> & { id: string }): BoardTeam {
  return {
    dutyId: null,
    dutyLabel: "",
    label: "Team 1",
    sort: 1,
    members: [],
    ...partial,
  };
}

const pooja: DutyChoice = { id: "duty-pooja", label: "Pooja" };
const cleaning: DutyChoice = { id: "duty-cleaning", label: "Hall cleaning" };

describe("boardSections", () => {
  it("lists every active duty, including one with no teams", () => {
    const sections = boardSections([pooja, cleaning], [], "Unassigned");

    expect(sections.map((section) => [section.label, section.canAddTeam])).toEqual([
      ["Pooja", true],
      ["Hall cleaning", true],
    ]);
    expect(sections.every((section) => section.teams.length === 0)).toBe(true);
  });

  it("keeps a deactivated duty's teams under its own label, without add-team", () => {
    const board = [
      makeTeam({ id: "t1", dutyId: "duty-retired", dutyLabel: "Garden", label: "Team 2" }),
    ];

    const sections = boardSections([pooja], board, "Unassigned");
    const retired = sections.find((section) => section.id === "duty-retired");

    expect(retired?.label).toBe("Garden");
    expect(retired?.canAddTeam).toBe(false);
    expect(retired?.teams.map((team) => team.id)).toEqual(["t1"]);
  });

  it("groups teams with no duty under Unassigned, without add-team", () => {
    const board = [makeTeam({ id: "t1" })];

    const sections = boardSections([pooja], board, "Unassigned");
    const unassigned = sections.find((section) => section.id === "unassigned");

    expect(unassigned?.label).toBe("Unassigned");
    expect(unassigned?.canAddTeam).toBe(false);
    expect(unassigned?.teams.map((team) => team.id)).toEqual(["t1"]);
  });
});
