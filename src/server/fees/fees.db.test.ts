import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { strings } from "@/lib/strings";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { document, payment } from "@/server/db/schema";
import { createChild, createUser, resetDatabase } from "../../../tests/db/helpers";

import { createFee, deleteFee, recordPayment, updateFee, voidPayment } from "./mutations";
import { listChildFees, pendingDues } from "./queries";

beforeEach(async () => {
  await resetDatabase();
  await getDb().execute(sql`select seed_defaults()`);
});

let userCount = 0;

async function makeUser(role: SessionUser["role"]): Promise<SessionUser> {
  userCount += 1;
  const email = `${role}-${userCount}@example.com`;
  const { id } = await createUser(role, email);
  return { id, name: `TEST ${role} ${userCount}`, email, role };
}

const termFee = {
  academicYear: "2026-27",
  description: "Term 1 fees",
  amount: 100000,
  dueOn: "2026-06-15",
};

async function addFee(
  admin: SessionUser,
  childId: string,
  overrides: Partial<typeof termFee> = {},
): Promise<string> {
  const saved = await createFee(admin, { childId, ...termFee, ...overrides });
  return saved.id;
}

describe("fee balance (06-testing § Required tests by area)", () => {
  it("sums several payments and leaves the rest outstanding", async () => {
    const admin = await makeUser("admin");
    const { id: childId } = await createChild("Fees Child");
    const feeId = await addFee(admin, childId);

    await recordPayment(admin, {
      feeId,
      amount: 30000,
      paidOn: "2026-06-20",
      modeKey: "cash",
    });
    await recordPayment(admin, {
      feeId,
      amount: 20050,
      paidOn: "2026-07-01",
      modeKey: "upi",
    });

    const result = await listChildFees(admin, childId);
    expect(result.fees).toHaveLength(1);
    expect(result.fees[0]).toMatchObject({
      id: feeId,
      amountDuePaise: 100000,
      paidPaise: 50050,
      balancePaise: 49950,
    });
    expect(result.fees[0]?.payments.map((row) => row.modeLabel).sort()).toEqual([
      "Cash",
      "UPI",
    ]);
    expect(result.totals).toEqual({
      duePaise: 100000,
      paidPaise: 50050,
      balancePaise: 49950,
    });
  });

  it("excludes a voided payment from the balance but keeps the row (D12)", async () => {
    const admin = await makeUser("admin");
    const { id: childId } = await createChild("Void Child");
    const feeId = await addFee(admin, childId);

    const first = await recordPayment(admin, { feeId, amount: 20000, paidOn: "2026-06-20" });
    await recordPayment(admin, { feeId, amount: 10000, paidOn: "2026-06-21" });
    await voidPayment(admin, { id: first.id });

    const result = await listChildFees(admin, childId);
    expect(result.fees[0]).toMatchObject({ paidPaise: 10000, balancePaise: 90000 });
    expect(result.fees[0]?.payments).toHaveLength(1);

    const [voided] = await getDb()
      .select({ deletedAt: payment.deletedAt })
      .from(payment)
      .where(eq(payment.id, first.id));
    expect(voided?.deletedAt).not.toBeNull();
  });

  it("edits a fee and keeps its payments", async () => {
    const admin = await makeUser("admin");
    const { id: childId } = await createChild("Edit Child");
    const feeId = await addFee(admin, childId);
    await recordPayment(admin, { feeId, amount: 20000, paidOn: "2026-06-20" });

    await updateFee(admin, {
      id: feeId,
      academicYear: "2026-27",
      description: "Term 1 fees, revised",
      amount: 150000,
      dueOn: "2026-06-30",
    });

    const result = await listChildFees(admin, childId);
    expect(result.fees[0]).toMatchObject({
      description: "Term 1 fees, revised",
      amountDuePaise: 150000,
      paidPaise: 20000,
      balancePaise: 130000,
      dueOn: "2026-06-30",
    });
  });

  it("hides a soft-deleted fee from the profile and the pending list", async () => {
    const admin = await makeUser("admin");
    const { id: childId } = await createChild("Deleted Child");
    const feeId = await addFee(admin, childId);
    await deleteFee(admin, { id: feeId });

    const result = await listChildFees(admin, childId);
    expect(result.fees).toEqual([]);
    expect(result.totals).toEqual({ duePaise: 0, paidPaise: 0, balancePaise: 0 });
    expect(await pendingDues(admin)).toEqual([]);
  });
});

describe("pending dues", () => {
  it("lists only fees with a balance, earliest due first", async () => {
    const admin = await makeUser("admin");
    const { id: laterChild } = await createChild("Later Child");
    const { id: soonerChild } = await createChild("Sooner Child");
    const { id: paidChild } = await createChild("Paid Child");

    await addFee(admin, laterChild, { dueOn: "2999-01-01" });
    await addFee(admin, soonerChild, { dueOn: "2020-01-01" });
    const paidFee = await addFee(admin, paidChild, { dueOn: "2020-01-01" });
    await recordPayment(admin, { feeId: paidFee, amount: 100000, paidOn: "2020-01-05" });

    const rows = await pendingDues(admin);
    expect(rows.map((row) => row.childName)).toEqual(["Sooner Child", "Later Child"]);
    expect(rows.every((row) => row.balancePaise > 0)).toBe(true);
  });

  it("overdueOnly keeps only dates before today", async () => {
    const admin = await makeUser("admin");
    const { id: overdueChild } = await createChild("Overdue Child");
    const { id: futureChild } = await createChild("Future Child");

    await addFee(admin, overdueChild, { dueOn: "2020-01-01" });
    await addFee(admin, futureChild, { dueOn: "2999-01-01" });

    const rows = await pendingDues(admin, { overdueOnly: true });
    expect(rows.map((row) => row.childName)).toEqual(["Overdue Child"]);
  });

  it("breaks a due-date tie by the larger balance first", async () => {
    const admin = await makeUser("admin");
    const { id: smallChild } = await createChild("Small Dues Child");
    const { id: bigChild } = await createChild("Big Dues Child");

    await addFee(admin, smallChild, { dueOn: "2020-01-01", amount: 10000 });
    await addFee(admin, bigChild, { dueOn: "2020-01-01", amount: 50000 });

    const rows = await pendingDues(admin, { overdueOnly: true });
    expect(rows.map((row) => row.childName)).toEqual(["Big Dues Child", "Small Dues Child"]);
  });
});

describe("permissions", () => {
  it("lets management and coordinator read but only admin write", async () => {
    const admin = await makeUser("admin");
    const management = await makeUser("management");
    const coordinator = await makeUser("coordinator");
    const teacher = await makeUser("teacher");
    const { id: childId } = await createChild("Role Child");
    await addFee(admin, childId);

    await expect(createFee(management, { childId, ...termFee })).rejects.toThrow("fee.write");
    await expect(createFee(coordinator, { childId, ...termFee })).rejects.toThrow("fee.write");
    await expect(createFee(teacher, { childId, ...termFee })).rejects.toThrow("fee.write");

    await expect(listChildFees(management, childId)).resolves.toBeTruthy();
    await expect(listChildFees(coordinator, childId)).resolves.toBeTruthy();
    await expect(listChildFees(teacher, childId)).rejects.toThrow("fee.read");
    await expect(pendingDues(teacher)).rejects.toThrow("fee.read");
  });
});

describe("payment receipt", () => {
  it("refuses to void a payment of a soft-deleted fee", async () => {
    const admin = await makeUser("admin");
    const { id: childId } = await createChild("Deleted Fee Void Child");
    const feeId = await addFee(admin, childId);
    const made = await recordPayment(admin, { feeId, amount: 20000, paidOn: "2026-06-20" });
    await deleteFee(admin, { id: feeId });

    await expect(voidPayment(admin, { id: made.id })).rejects.toThrow(
      strings.fees.errors.paymentMissing,
    );
  });

  it("accepts a receipt document of the same child and refuses another child's", async () => {
    const admin = await makeUser("admin");
    const { id: childId } = await createChild("Receipt Child");
    const { id: otherChildId } = await createChild("Other Child");
    const feeId = await addFee(admin, childId);

    const [own] = await getDb()
      .insert(document)
      .values({ childId, filePath: "receipts/own-child.pdf", uploadedBy: admin.id })
      .returning({ id: document.id });
    const [other] = await getDb()
      .insert(document)
      .values({ childId: otherChildId, filePath: "receipts/other-child.pdf" })
      .returning({ id: document.id });
    if (!own || !other) throw new Error("insert failed");

    await expect(
      recordPayment(admin, { feeId, amount: 10000, receiptDocumentId: own.id }),
    ).resolves.toBeTruthy();
    await expect(
      recordPayment(admin, { feeId, amount: 10000, receiptDocumentId: other.id }),
    ).rejects.toThrow(strings.fees.errors.receiptUnknown);
  });
});
