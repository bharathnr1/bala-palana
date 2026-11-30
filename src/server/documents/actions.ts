"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/server/auth/action";
import { action } from "@/server/auth/action";

import {
  beginDocumentUpload,
  beginDocumentUploadSchema,
  deleteDocument,
  documentIdSchema,
  saveDocument,
  saveDocumentSchema,
  setProfilePhoto,
  setProfilePhotoSchema,
} from "./mutations";
import { getDocumentUrl } from "./queries";

const begin = action(beginDocumentUploadSchema, async (input, user) =>
  beginDocumentUpload(user, input),
);

const save = action(saveDocumentSchema, async (input, user) => {
  const result = await saveDocument(user, input);
  revalidatePath(`/children/${result.childId}`);
  return result;
});

const remove = action(documentIdSchema, async (input, user) => {
  const result = await deleteDocument(user, input);
  if (result.childId) revalidatePath(`/children/${result.childId}`);
  return result;
});

const setPhoto = action(setProfilePhotoSchema, async (input, user) => {
  const result = await setProfilePhoto(user, input);
  revalidatePath(`/children/${result.childId}`);
  return result;
});

const url = action(documentIdSchema, async (input, user) => getDocumentUrl(user, input.id));

export async function beginDocumentUploadAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; uploadUrl: string; path: string }>> {
  return begin(formData);
}

export async function saveDocumentAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; childId: string }>> {
  return save(formData);
}

export async function deleteDocumentAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; childId: string | null }>> {
  return remove(formData);
}

export async function setProfilePhotoAction(
  formData: FormData,
): Promise<ActionResult<{ childId: string }>> {
  return setPhoto(formData);
}

export async function documentUrlAction(formData: FormData): Promise<ActionResult<string>> {
  return url(formData);
}
