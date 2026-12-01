import { describe, expect, it } from "vitest";

import { conversionRate } from "./funnel";

describe("conversionRate", () => {
  it("counts selected students against every enquiry", () => {
    expect(
      conversionRate([
        { statusKey: "application_received", count: 6 },
        { statusKey: "selected_for_interview", count: 2 },
        { statusKey: "selected_as_student", count: 2 },
      ]),
    ).toBe(20);
  });

  it("rounds to one decimal", () => {
    expect(
      conversionRate([
        { statusKey: "application_received", count: 2 },
        { statusKey: "selected_as_student", count: 1 },
      ]),
    ).toBe(33.3);
  });

  it("returns null for an empty funnel", () => {
    expect(conversionRate([])).toBeNull();
    expect(conversionRate([{ statusKey: "application_received", count: 0 }])).toBeNull();
  });
});
