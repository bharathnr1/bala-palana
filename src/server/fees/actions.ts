"use server";

/**
 * The Server Actions for fees (M7-01). The logic lives in `mutations.ts` so
 * the DB tests can call it without a form; this file only wires the cache
 * invalidation that works inside a request.
 */
import { revalidatePath } from "next/cache";

import { action } from "@/server/auth/action";

import {
  createFee,
  createFeeSchema,
  deleteFee,
  deleteFeeSchema,
  recordPayment,
  recordPaymentSchema,
  updateFee,
  updateFeeSchema,
  voidPayment,
  voidPaymentSchema,
} from "./mutations";

function revalidateFees(childId: string): void {
  revalidatePath(`/children/${childId}`);
  revalidatePath("/fees");
  revalidatePath("/fees/pending");
}

export const createFeeAction = action(createFeeSchema, async (input, user) => {
  const saved = await createFee(user, input);
  revalidateFees(saved.childId);
  return saved;
});

export const updateFeeAction = action(updateFeeSchema, async (input, user) => {
  const saved = await updateFee(user, input);
  revalidateFees(saved.childId);
  return saved;
});

export const deleteFeeAction = action(deleteFeeSchema, async (input, user) => {
  const saved = await deleteFee(user, input);
  revalidateFees(saved.childId);
  return saved;
});

export const recordPaymentAction = action(recordPaymentSchema, async (input, user) => {
  const saved = await recordPayment(user, input);
  revalidateFees(saved.childId);
  return saved;
});

export const voidPaymentAction = action(voidPaymentSchema, async (input, user) => {
  const saved = await voidPayment(user, input);
  revalidateFees(saved.childId);
  return saved;
});
