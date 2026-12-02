import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";

import { getDb } from "@/server/db/client";
import { mutate } from "@/server/db/mutate";
import { appUser } from "@/server/db/schema";

import { checkInvite } from "./invite";

export type SignInResult =
  | { ok: true }
  | { ok: false; reason: "not_invited" | "inactive" };

/**
 * The one post-authentication step shared by password, Google and email-code
 * sign-in (03 § Sign-in): apply the invite allowlist, link the Supabase auth
 * user on first sign-in, and record the sign-in. An uninvited or deactivated
 * user is signed straight back out.
 */
export async function completeSignIn(
  supabase: SupabaseClient,
  authUser: User,
): Promise<SignInResult> {
  const email = authUser.email;
  const [row] = email
    ? await getDb().select().from(appUser).where(eq(appUser.email, email)).limit(1)
    : [];

  if (!row) {
    await supabase.auth.signOut();
    return { ok: false, reason: "not_invited" };
  }

  const outcome = checkInvite(row);
  if (!outcome.ok) {
    await supabase.auth.signOut();
    return { ok: false, reason: outcome.reason };
  }

  if (!row.authUserId) {
    await mutate(row, (tx) =>
      tx.update(appUser).set({ authUserId: authUser.id }).where(eq(appUser.id, row.id)),
    );
  }
  await mutate(row, (tx) =>
    tx.update(appUser).set({ lastSeenAt: new Date() }).where(eq(appUser.id, row.id)),
  );

  return { ok: true };
}