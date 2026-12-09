import { describe, expect, it } from "vitest";

import { saveCycleDatesSchema, setMemberDatesSchema } from "./mutations";

const id = "11111111-1111-4111-8111-111111111111";

describe("duty date schemas", () => {
  it("rejects impossible calendar dates", () => {
    expect(
      saveCycleDatesSchema.safeParse({ id, startOn: "2027-02-29", endOn: "2027-03-01" }).success,
    ).toBe(false);
    expect(setMemberDatesSchema.safeParse({ id, toOn: "2027-02-29" }).success).toBe(false);
  });

  it("accepts real dates and blank optional member dates", () => {
    expect(
      saveCycleDatesSchema.safeParse({ id, startOn: "2028-02-29", endOn: "2028-03-01" }).success,
    ).toBe(true);
    expect(setMemberDatesSchema.safeParse({ id, fromOn: "", toOn: "" }).success).toBe(true);
  });
});
