import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";

import { env } from "@/lib/env";
import type { Role } from "@/lib/permissions";
import { TEST_USER_COOKIE } from "@/lib/test-auth";
import { getDb } from "@/server/db/client";
import { appUser } from "@/server/db/schema";
import { mutate } from "@/server/db/mutate";

import { checkInvite } from "./invite";
import { createSupabaseServerClient } from "./supabase";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

type AppUserRow = typeof appUser.$inferSelect;

function toSessionUser(row: AppUserRow): SessionUser {
  return { id: row.id, name: row.name, email: row.email, role: row.role };
}

async function findByEmail(email: string): Promise<AppUserRow | undefined> {
  const [row] = await getDb().select().from(appUser).where(eq(appUser.email, email)).limit(1);
  return row;
}

const LAST_SEEN_TOUCH_AFTER_MS = 60 * 60 * 1000;

/**
 * The once-an-hour rule, pure so it can be tested. The SQL in `touchLastSeen`
 * remains the authority; this only avoids opening a transaction on every page
 * view (and every prefetch) when the row was already touched recently. The
 * strict `>` matches the SQL's `last_seen_at < now() - interval '1 hour'`.
 */
export function shouldTouchLastSeen(lastSeenAt: Date | null, now: Date): boolean {
  return lastSeenAt === null || now.getTime() - lastSeenAt.getTime() > LAST_SEEN_TOUCH_AFTER_MS;
}

/** Marks her as seen at most once an hour, so page views don't flood the audit log. */
async function touchLastSeen(row: AppUserRow): Promise<void> {
  await mutate(row, (tx) =>
    tx
      .update(appUser)
      .set({ lastSeenAt: new Date() })
      .where(
        and(
          eq(appUser.id, row.id),
          sql`(${appUser.lastSeenAt} is null or ${appUser.lastSeenAt} < now() - interval '1 hour')`,
        ),
      ),
  );
}

async function testModeUser(): Promise<SessionUser> {
  const store = await cookies();
  const id = store.get(TEST_USER_COOKIE)?.value;
  if (!id) redirect("/login");

  const [row] = await getDb().select().from(appUser).where(eq(appUser.id, id)).limit(1);
  if (!row || !row.active) {
    // A Server Component cannot delete cookies; this handler can.
    redirect("/auth/clear?reason=inactive");
  }

  return toSessionUser(row);
}

/**
 * The signed-in user, or a redirect to `/login` (03-auth-and-access
 * § Sign-in). Memoised per request, so a page can call it in several places.
 *
 * The allowlist and the `active` flag are re-checked on every request: a user
 * who is deactivated mid-session is signed out on her next request.
 */
export const requireUser = cache(async (): Promise<SessionUser> => {
  if (env().AUTH_MODE === "test") return testModeUser();

  const supabase = await createSupabaseServerClient();
  // `getClaims()` verifies the access token's signature and expiry locally
  // against the project's JWKS (cached per instance), instead of calling the
  // Auth server on every page and action. A project on a legacy symmetric
  // secret falls back to `getUser()` inside the SDK, so verification is never
  // weaker than before.
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const email = claims?.email;
  const authUserId = claims?.sub;
  if (error || !email || !authUserId) redirect("/login");

  const row = await findByEmail(email);
  if (!row) {
    await supabase.auth.signOut();
    redirect("/login?error=not_invited");
  }

  const outcome = checkInvite(row);
  if (!outcome.ok) {
    await supabase.auth.signOut();
    redirect(`/login?error=${outcome.reason}`);
  }

  if (!row.authUserId) {
    await mutate(row, (tx) =>
      tx.update(appUser).set({ authUserId }).where(eq(appUser.id, row.id)),
    );
  }

  // Bookkeeping, not something the reader waits for: `after` runs it once the
  // response is on its way (Next 16 `after`).
  if (shouldTouchLastSeen(row.lastSeenAt, new Date())) {
    after(() =>
      touchLastSeen(row).catch(() => {
        // Ids only (AGENTS.md § Privacy in code); the write is bookkeeping.
        console.error(`last-seen touch failed for user ${row.id}`);
      }),
    );
  }

  return toSessionUser(row);
});
