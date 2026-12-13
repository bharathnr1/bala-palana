import "server-only";

import { and, asc, desc, eq, gt, inArray, isNull, lt } from "drizzle-orm";

import { todayISO } from "@/lib/dates";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { appUser, lookup, payment } from "@/server/db/schema";
import { vFeeBalance } from "@/server/db/schema/views";
import { activeLookups, lookupsOf } from "@/server/lookups";

export type FeePaymentRow = {
  id: string;
  amountPaise: number;
  paidOn: string;
  modeLabel: string | null;
  reference: string | null;
  receiptDocumentId: string | null;
  recordedByName: string | null;
};

export type FeeWithBalance = {
  id: string;
  academicYear: string;
  description: string;
  amountDuePaise: number;
  dueOn: string | null;
  paidPaise: number;
  balancePaise: number;
  payments: FeePaymentRow[];
};

export type FeeTotals = {
  duePaise: number;
  paidPaise: number;
  balancePaise: number;
};

export type ChildFees = {
  fees: FeeWithBalance[];
  totals: FeeTotals;
};

/**
 * Every live fee for one child with its payments and balance (M7-01, read by
 * the profile's Fees tab in M7-02). Soft-deleted fees and payments are already
 * absent from the view (D11, D12).
 */
export async function listChildFees(
  user: SessionUser,
  childId: string,
): Promise<ChildFees> {
  assertCan(user, "fee.read");

  const fees = await getDb()
    .select({
      id: vFeeBalance.feeId,
      academicYear: vFeeBalance.academicYear,
      description: vFeeBalance.description,
      amountDuePaise: vFeeBalance.amountDuePaise,
      dueOn: vFeeBalance.dueOn,
      paidPaise: vFeeBalance.paidPaise,
      balancePaise: vFeeBalance.balancePaise,
    })
    .from(vFeeBalance)
    .where(eq(vFeeBalance.childId, childId))
    .orderBy(desc(vFeeBalance.academicYear), asc(vFeeBalance.dueOn), asc(vFeeBalance.description));

  if (fees.length === 0) {
    return { fees: [], totals: { duePaise: 0, paidPaise: 0, balancePaise: 0 } };
  }

  const payments = await getDb()
    .select({
      id: payment.id,
      feeId: payment.feeId,
      amountPaise: payment.amountPaise,
      paidOn: payment.paidOn,
      modeLabel: lookup.label,
      reference: payment.reference,
      receiptDocumentId: payment.receiptDocumentId,
      recordedByName: appUser.name,
    })
    .from(payment)
    .leftJoin(lookup, eq(lookup.id, payment.modeId))
    .leftJoin(appUser, eq(appUser.id, payment.recordedBy))
    .where(
      and(
        inArray(
          payment.feeId,
          fees.map((row) => row.id),
        ),
        isNull(payment.deletedAt),
      ),
    )
    .orderBy(desc(payment.paidOn), desc(payment.createdAt));

  const byFee = new Map<string, FeePaymentRow[]>();
  for (const row of payments) {
    const list = byFee.get(row.feeId) ?? [];
    list.push({
      id: row.id,
      amountPaise: row.amountPaise,
      paidOn: row.paidOn,
      modeLabel: row.modeLabel,
      reference: row.reference,
      receiptDocumentId: row.receiptDocumentId,
      recordedByName: row.recordedByName,
    });
    byFee.set(row.feeId, list);
  }

  const totals = fees.reduce(
    (sum, row) => ({
      duePaise: sum.duePaise + row.amountDuePaise,
      paidPaise: sum.paidPaise + row.paidPaise,
      balancePaise: sum.balancePaise + row.balancePaise,
    }),
    { duePaise: 0, paidPaise: 0, balancePaise: 0 },
  );

  return {
    fees: fees.map((row) => ({ ...row, payments: byFee.get(row.id) ?? [] })),
    totals,
  };
}

export type PaymentModeOption = { key: string; label: string };

/** The payment modes the form offers (D7: keys to the server, never labels). */
export async function paymentModes(user: SessionUser): Promise<PaymentModeOption[]> {
  assertCan(user, "fee.read");

  const rows = lookupsOf(await activeLookups(), "payment_mode");
  return rows.map(({ key, label }) => ({ key, label }));
}

export type PendingDue = {
  feeId: string;
  childId: string;
  childName: string;
  academicYear: string;
  description: string;
  amountDuePaise: number;
  paidPaise: number;
  balancePaise: number;
  dueOn: string | null;
};

/**
 * Fees that still have money outstanding, due date first and the larger
 * balance first within a date (M7-01, read by `/fees/pending` in M7-02; the
 * UI spec sorts the list by due date and amount). The list is capped like the
 * admissions board, because a whole school can have more open fees than a
 * phone should render at once.
 */
export const PENDING_DUES_LIMIT = 500;

export async function pendingDues(
  user: SessionUser,
  options: { overdueOnly?: boolean } = {},
): Promise<PendingDue[]> {
  assertCan(user, "fee.read");

  const overdue = options.overdueOnly
    ? lt(vFeeBalance.dueOn, todayISO())
    : undefined;

  return getDb()
    .select({
      feeId: vFeeBalance.feeId,
      childId: vFeeBalance.childId,
      childName: vFeeBalance.childName,
      academicYear: vFeeBalance.academicYear,
      description: vFeeBalance.description,
      amountDuePaise: vFeeBalance.amountDuePaise,
      paidPaise: vFeeBalance.paidPaise,
      balancePaise: vFeeBalance.balancePaise,
      dueOn: vFeeBalance.dueOn,
    })
    .from(vFeeBalance)
    .where(and(gt(vFeeBalance.balancePaise, 0), overdue))
    .orderBy(asc(vFeeBalance.dueOn), desc(vFeeBalance.balancePaise))
    .limit(PENDING_DUES_LIMIT);
}
