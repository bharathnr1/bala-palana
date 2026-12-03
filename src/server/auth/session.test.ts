import { describe, expect, it } from "vitest";

import { shouldTouchLastSeen } from "./session";

describe("shouldTouchLastSeen", () => {
  const now = new Date("2026-12-03T10:00:00Z");

  it("touches a user who has never been seen", () => {
    expect(shouldTouchLastSeen(null, now)).toBe(true);
  });

  it("skips a user seen within the hour", () => {
    expect(shouldTouchLastSeen(new Date("2026-12-03T09:30:00Z"), now)).toBe(false);
  });

  it("skips exactly at the hour boundary, matching the SQL's strict comparison", () => {
    expect(shouldTouchLastSeen(new Date("2026-12-03T09:00:00Z"), now)).toBe(false);
  });

  it("touches just after the hour", () => {
    expect(shouldTouchLastSeen(new Date("2026-12-03T08:59:59.999Z"), now)).toBe(true);
  });

  it("touches after more than an hour", () => {
    expect(shouldTouchLastSeen(new Date("2026-12-03T08:00:00Z"), now)).toBe(true);
  });
});
