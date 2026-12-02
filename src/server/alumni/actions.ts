"use server";

/**
 * The Server Actions for alumni (M8-04). The logic lives in `mutations.ts` so
 * the DB tests can call it without a form; this file wires the shapes and the
 * cache invalidation that only works inside a request.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { action, type ActionResult } from "@/server/auth/action";

import {
  logAlumniInteractionRecord,
  logInteractionSchema,
  markAlumnaSchema,
  markChildAlumnaRecord,
} from "./mutations";

const mark = action(markAlumnaSchema, async (input, user) => {
  const result = await markChildAlumnaRecord(user, input);

  revalidatePath("/children");
  revalidatePath(`/children/${input.id}`);
  revalidatePath("/alumni");
  redirect(`/children/${input.id}`);
  return result;
});

const log = action(logInteractionSchema, async (input, user) => {
  const result = await logAlumniInteractionRecord(user, input);

  revalidatePath("/alumni");
  revalidatePath(`/children/${input.childId}`);
  return result;
});

/** Form entry points; the wrappers above own the validation and the guards. */
export async function markChildAlumna(formData: FormData): Promise<ActionResult<unknown>> {
  return mark(formData);
}

export async function logAlumniInteraction(formData: FormData): Promise<ActionResult<unknown>> {
  return log(formData);
}
