"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/server/auth/action";
import { action } from "@/server/auth/action";

import {
  addEducation,
  addEducationSchema,
  deleteEducation,
  deleteEducationSchema,
  linkGuardian,
  linkGuardianSchema,
  searchGuardiansSchema,
  updateGuardian,
  updateGuardianSchema,
} from "./mutations";
import { searchGuardians, type GuardianSearchRow } from "./queries";

const update = action(updateGuardianSchema, async (input, user) => {
  const result = await updateGuardian(user, input);
  revalidatePath(`/children/${result.childId}`);
  return result;
});

const link = action(linkGuardianSchema, async (input, user) => {
  const result = await linkGuardian(user, input);
  revalidatePath(`/children/${result.childId}`);
  return result;
});

const search = action(searchGuardiansSchema, async (input, user) =>
  searchGuardians(user, input.query),
);

const addSchool = action(addEducationSchema, async (input, user) => {
  const result = await addEducation(user, input);
  revalidatePath(`/children/${result.childId}`);
  return result;
});

const removeSchool = action(deleteEducationSchema, async (input, user) => {
  const result = await deleteEducation(user, input);
  revalidatePath(`/children/${result.childId}`);
  return result;
});

export async function updateGuardianAction(
  formData: FormData,
): Promise<ActionResult<{ childId: string }>> {
  return update(formData);
}

export async function linkGuardianAction(
  formData: FormData,
): Promise<ActionResult<{ childId: string }>> {
  return link(formData);
}

export async function searchGuardiansAction(
  formData: FormData,
): Promise<ActionResult<GuardianSearchRow[]>> {
  return search(formData);
}

export async function addEducationAction(
  formData: FormData,
): Promise<ActionResult<{ childId: string }>> {
  return addSchool(formData);
}

export async function deleteEducationAction(
  formData: FormData,
): Promise<ActionResult<{ childId: string }>> {
  return removeSchool(formData);
}
