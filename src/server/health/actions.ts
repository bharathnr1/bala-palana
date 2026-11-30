"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/server/auth/action";
import { action } from "@/server/auth/action";

import { saveHealthProfile, saveHealthProfileSchema } from "./mutations";

const save = action(saveHealthProfileSchema, async (input, user) => {
  const result = await saveHealthProfile(user, input);
  revalidatePath(`/children/${result.childId}`);
  return result;
});

export async function saveHealthProfileAction(
  formData: FormData,
): Promise<ActionResult<{ childId: string }>> {
  return save(formData);
}
