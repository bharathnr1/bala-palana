import { describe, expect, it } from "vitest";

import { changedFields, formatAuditValue } from "./audit";

describe("changedFields", () => {
  it("returns only the fields that differ, sorted", () => {
    expect(
      changedFields(
        { name: "Old", phone: "111", stage: "student" },
        { name: "Old", phone: "222", stage: "alumna" },
      ),
    ).toEqual([
      { field: "phone", before: "111", after: "222" },
      { field: "stage", before: "student", after: "alumna" },
    ]);
  });

  it("shows added and removed keys", () => {
    expect(changedFields({ a: 1 }, { b: 2 })).toEqual([
      { field: "a", before: 1, after: null },
      { field: "b", before: null, after: 2 },
    ]);
  });

  it("treats missing and null as different", () => {
    expect(changedFields({ note: "kept" }, { note: null })).toEqual([
      { field: "note", before: "kept", after: null },
    ]);
  });

  it("returns nothing when the row did not change", () => {
    expect(changedFields(null, null)).toEqual([]);
    expect(changedFields({ a: [1, 2] }, { a: [1, 2] })).toEqual([]);
  });
});

describe("formatAuditValue", () => {
  it("renders scalars and JSON", () => {
    expect(formatAuditValue(null)).toBe("—");
    expect(formatAuditValue("text")).toBe("text");
    expect(formatAuditValue({ a: 1 })).toBe('{"a":1}');
  });
});
