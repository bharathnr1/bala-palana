import { randomUUID } from "node:crypto";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/server/db/client";
import { appUser } from "@/server/db/schema";
import { createUser, resetDatabase } from "../../../tests/db/helpers";

import { completeSignIn } from "./sign-in";

beforeEach(resetDatabase);

function fakeSupabase() {
  const signOut = vi.fn(async () => ({ error: null }));
  const client = { auth: { signOut } } as unknown as SupabaseClient;
  return { client, signOut };
}

function authUser(email: string): User {
  return { id: randomUUID(), email } as User;
}

describe("completeSignIn", () => {
  it("links the auth user and records the sign-in for an invited user", async () => {
    const user = await createUser("teacher", "invited@example.com");
    const { client, signOut } = fakeSupabase();
    const auth = authUser("invited@example.com");

    await expect(completeSignIn(client, auth)).resolves.toEqual({ ok: true });

    const [row] = await getDb().select().from(appUser).where(eq(appUser.id, user.id));
    expect(row?.authUserId).toBe(auth.id);
    expect(row?.lastSeenAt).not.toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("signs out an email that is not on the allowlist", async () => {
    const { client, signOut } = fakeSupabase();

    const result = await completeSignIn(client, authUser("stranger@example.com"));

    expect(result).toEqual({ ok: false, reason: "not_invited" });
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("signs out a deactivated user", async () => {
    const user = await createUser("teacher", "inactive@example.com");
    await getDb().update(appUser).set({ active: false }).where(eq(appUser.id, user.id));
    const { client, signOut } = fakeSupabase();

    const result = await completeSignIn(client, authUser("inactive@example.com"));

    expect(result).toEqual({ ok: false, reason: "inactive" });
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("signs out an auth record with no email", async () => {
    const { client, signOut } = fakeSupabase();

    const result = await completeSignIn(client, { id: randomUUID() } as User);

    expect(result).toEqual({ ok: false, reason: "not_invited" });
    expect(signOut).toHaveBeenCalledOnce();
  });
});