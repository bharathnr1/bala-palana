import "server-only";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { todayISO } from "@/lib/dates";
import { parseINRToPaise } from "@/lib/money";
import { strings } from "@/lib/strings";
import { AppError } from "@/server/auth/errors";
import { assertCan } from "@/server/auth/permissions";
import type { SessionUser } from "@/server/auth/session";
import { mutate, type Tx } from "@/server/db/mutate";
import { child, document, fee, lookup, payment } from "@/server/db/schema";

const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max).optional());

const optionalDate = z.preprocess(blankToUndefined, z.iso.date(strings.fees.errors.date).optional());

/**
 * A form sends rupees as text. `parseINRToPaise` accepts `1234`, `1,234.50`
 * and `₹1,234.50`, and the parsed integer paise is what the database stores
 * (D27). Text it cannot parse becomes `null`, which `z.number()` reports with
 * the same friendly message as a zero amount.
 */
const amountField = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  return parseINRToPaise(value);
}, z.number({ error: strings.fees.errors.amount }).int().positive(strings.fees.errors.amount));

const academicYearField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}$/, strings.fees.errors.year);

/** A due amount for one child and year (M7-01, D11). */
export const createFeeSchema = z.object({
  childId: z.uuid(),
  academicYear: academicYearField,
  description: z.string().trim().min(1, strings.fees.errors.description).max(500),
  amount: amountField,
  dueOn: optionalDate,
});

/** An edit is addressed by the fee id; the child does not move between rows. */
export const updateFeeSchema = z.object({
  id: z.uuid(),
  academicYear: academicYearField,
  description: z.string().trim().min(1, strings.fees.errors.description).max(500),
  amount: amountField,
  dueOn: optionalDate,
});

export const deleteFeeSchema = z.object({ id: z.uuid() });

/** A payment against one fee; several instalments are normal (D11). */
export const recordPaymentSchema = z.object({
  feeId: z.uuid(),
  amount: amountField,
  paidOn: optionalDate,
  modeKey: z.preprocess(blankToUndefined, z.string().trim().max(60).optional()),
  reference: optionalText(200),
  receiptDocumentId: z.preprocess(blankToUndefined, z.uuid().optional()),
});

export const voidPaymentSchema = z.object({ id: z.uuid() });

export type CreateFeeInput = z.infer<typeof createFeeSchema>;
export type UpdateFeeInput = z.infer<typeof updateFeeSchema>;
export type DeleteFeeInput = z.infer<typeof deleteFeeSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type VoidPaymentInput = z.infer<typeof voidPaymentSchema>;

async function requireChild(tx: Tx, childId: string): Promise<void> {
  const [row] = await tx
    .select({ id: child.id })
    .from(child)
    .where(and(eq(child.id, childId), isNull(child.anonymisedAt)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND", strings.fees.errors.childMissing);
}

/**
 * A fee that has been soft-deleted is gone as far as the app is concerned
 * (D12), and so is one belonging to an anonymised child.
 */
async function requireFee(tx: Tx, id: string): Promise<{ childId: string }> {
  const [row] = await tx
    .select({
      childId: fee.childId,
      deletedAt: fee.deletedAt,
      anonymisedAt: child.anonymisedAt,
    })
    .from(fee)
    .innerJoin(child, eq(fee.childId, child.id))
    .where(eq(fee.id, id))
    .limit(1);
  if (!row || row.deletedAt || row.anonymisedAt) {
    throw new AppError("NOT_FOUND", strings.fees.errors.feeMissing);
  }
  return { childId: row.childId };
}

async function paymentModeId(tx: Tx, key: string): Promise<string> {
  const [row] = await tx
    .select({ id: lookup.id })
    .from(lookup)
    .where(
      and(eq(lookup.kind, "payment_mode"), eq(lookup.key, key), eq(lookup.active, true)),
    )
    .limit(1);
  if (!row) throw new AppError("INVALID", strings.fees.errors.modeUnknown);
  return row.id;
}

/** A receipt photo must already be a live document of the child the fee is for. */
async function assertReceipt(tx: Tx, documentId: string, childId: string): Promise<void> {
  const [row] = await tx
    .select({ childId: document.childId, deletedAt: document.deletedAt })
    .from(document)
    .where(eq(document.id, documentId))
    .limit(1);
  if (!row || row.deletedAt || row.childId !== childId) {
    throw new AppError("INVALID", strings.fees.errors.receiptUnknown);
  }
}

/** Adds a due amount. Only `fee.write` (admin) may change money (M7-01). */
export async function createFee(
  user: SessionUser,
  input: CreateFeeInput,
): Promise<{ id: string; childId: string }> {
  assertCan(user, "fee.write");

  return mutate(user, async (tx) => {
    await requireChild(tx, input.childId);

    const [saved] = await tx
      .insert(fee)
      .values({
        childId: input.childId,
        academicYear: input.academicYear,
        description: input.description,
        amountDuePaise: input.amount,
        dueOn: input.dueOn ?? null,
        createdBy: user.id,
      })
      .returning({ id: fee.id });
    if (!saved) throw new AppError("INVALID", strings.errors.unexpected);
    return { id: saved.id, childId: input.childId };
  });
}

/** Edits a live fee; payments and the audit trail are left untouched. */
export async function updateFee(
  user: SessionUser,
  input: UpdateFeeInput,
): Promise<{ id: string; childId: string }> {
  assertCan(user, "fee.write");

  return mutate(user, async (tx) => {
    const current = await requireFee(tx, input.id);

    await tx
      .update(fee)
      .set({
        academicYear: input.academicYear,
        description: input.description,
        amountDuePaise: input.amount,
        dueOn: input.dueOn ?? null,
      })
      .where(and(eq(fee.id, input.id), isNull(fee.deletedAt)));

    return { id: input.id, childId: current.childId };
  });
}

/** Soft-deletes a fee (D12); its payments stay in the history and audit log. */
export async function deleteFee(
  user: SessionUser,
  input: DeleteFeeInput,
): Promise<{ id: string; childId: string }> {
  assertCan(user, "fee.write");

  return mutate(user, async (tx) => {
    const current = await requireFee(tx, input.id);

    await tx
      .update(fee)
      .set({ deletedAt: new Date() })
      .where(and(eq(fee.id, input.id), isNull(fee.deletedAt)));

    return { id: input.id, childId: current.childId };
  });
}

/** Records one payment; the balance view derives the rest (M7-01, D11). */
export async function recordPayment(
  user: SessionUser,
  input: RecordPaymentInput,
): Promise<{ id: string; feeId: string; childId: string }> {
  assertCan(user, "fee.write");

  return mutate(user, async (tx) => {
    const current = await requireFee(tx, input.feeId);
    const modeId = input.modeKey ? await paymentModeId(tx, input.modeKey) : null;
    if (input.receiptDocumentId) {
      await assertReceipt(tx, input.receiptDocumentId, current.childId);
    }

    const [saved] = await tx
      .insert(payment)
      .values({
        feeId: input.feeId,
        amountPaise: input.amount,
        paidOn: input.paidOn ?? todayISO(),
        modeId,
        reference: input.reference ?? null,
        receiptDocumentId: input.receiptDocumentId ?? null,
        recordedBy: user.id,
      })
      .returning({ id: payment.id });
    if (!saved) throw new AppError("INVALID", strings.errors.unexpected);
    return { id: saved.id, feeId: input.feeId, childId: current.childId };
  });
}

/**
 * Voids a payment by soft-deleting it; the balance goes back up (D12). Like
 * every other fee write, it refuses a payment of a fee that is gone or whose
 * child is anonymised — the balance view counts neither.
 */
export async function voidPayment(
  user: SessionUser,
  input: VoidPaymentInput,
): Promise<{ id: string; feeId: string; childId: string }> {
  assertCan(user, "fee.write");

  return mutate(user, async (tx) => {
    const [row] = await tx
      .select({
        feeId: payment.feeId,
        childId: fee.childId,
        deletedAt: payment.deletedAt,
        feeDeletedAt: fee.deletedAt,
        anonymisedAt: child.anonymisedAt,
      })
      .from(payment)
      .innerJoin(fee, eq(payment.feeId, fee.id))
      .innerJoin(child, eq(fee.childId, child.id))
      .where(eq(payment.id, input.id))
      .limit(1);
    if (!row || row.deletedAt || row.feeDeletedAt || row.anonymisedAt) {
      throw new AppError("NOT_FOUND", strings.fees.errors.paymentMissing);
    }

    await tx
      .update(payment)
      .set({ deletedAt: new Date() })
      .where(and(eq(payment.id, input.id), isNull(payment.deletedAt)));

    return { id: input.id, feeId: row.feeId, childId: row.childId };
  });
}
