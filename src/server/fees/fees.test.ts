import { describe, expect, it } from "vitest";

import { strings } from "@/lib/strings";

import { createFeeSchema, recordPaymentSchema } from "./mutations";

const feeBase = {
  childId: "2e5b1e0a-1f1d-4b4c-9d3f-6f4c0f6a2b17",
  academicYear: "2026-27",
  description: "Term 1 fees",
  dueOn: "",
};

function parseFee(overrides: Record<string, unknown> = {}) {
  return createFeeSchema.safeParse({ ...feeBase, amount: "1000", ...overrides });
}

describe("createFeeSchema", () => {
  it("parses typed rupees into integer paise (D27)", () => {
    const result = parseFee({ amount: "₹1,234.50" });
    if (!result.success) throw new Error("expected a valid fee");
    expect(result.data.amount).toBe(123450);

    const plain = parseFee({ amount: "1,000" });
    if (!plain.success) throw new Error("expected a valid fee");
    expect(plain.data.amount).toBe(100000);
  });

  it("treats a blank due date as no date", () => {
    const result = parseFee();
    if (!result.success) throw new Error("expected a valid fee");
    expect(result.data.dueOn).toBeUndefined();
  });

  it("refuses zero, negative and unparseable amounts", () => {
    for (const amount of ["0", "-5", "abc", ""]) {
      const result = parseFee({ amount });
      if (result.success) throw new Error(`expected ${amount} to be rejected`);
      expect(result.error.issues.some((issue) => issue.message === strings.fees.errors.amount)).toBe(
        true,
      );
    }
  });

  it("refuses a malformed year, a missing description and a bad date", () => {
    expect(parseFee({ academicYear: "2026" }).success).toBe(false);
    expect(parseFee({ description: "  " }).success).toBe(false);
    expect(parseFee({ dueOn: "15-06-2026" }).success).toBe(false);
  });
});

describe("recordPaymentSchema", () => {
  const base = {
    feeId: "2e5b1e0a-1f1d-4b4c-9d3f-6f4c0f6a2b17",
    amount: "250.75",
  };

  it("parses the instalment and leaves the paid date optional", () => {
    const result = recordPaymentSchema.safeParse({ ...base, paidOn: "" });
    if (!result.success) throw new Error("expected a valid payment");
    expect(result.data.amount).toBe(25075);
    expect(result.data.paidOn).toBeUndefined();
  });

  it("requires a positive amount", () => {
    expect(recordPaymentSchema.safeParse({ ...base, amount: "0" }).success).toBe(false);
    expect(recordPaymentSchema.safeParse({ ...base, amount: "-10" }).success).toBe(false);
  });
});
