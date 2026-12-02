import { describe, expect, it } from "vitest";

import { safeNextPath } from "./auth-redirect";

describe("safeNextPath", () => {
  it("keeps same-origin paths", () => {
    expect(safeNextPath("/children")).toBe("/children");
    expect(safeNextPath("/")).toBe("/");
  });

  it("falls back to Home for missing or external values", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
  });
});
