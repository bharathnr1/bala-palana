"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { OTP_EXPIRY_SECONDS } from "@/lib/auth-constants";
import { env } from "@/lib/env";
import { TEST_USER_COOKIE } from "@/lib/test-auth";
import { getDb } from "@/server/db/client";
import { appUser } from "@/server/db/schema";

import { checkInvite } from "./invite";
import { requireUser } from "./session";
import { completeSignIn } from "./sign-in";
import { createSupabaseServerClient } from "./supabase";

const credentialsSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

const emailSchema = z.object({
  email: z.email(),
});

const codeSchema = z.object({
  code: z.string().trim().min(6).max(10),
});

const newPasswordSchema = z.object({
  password: z.string().min(8),
});

/** Holds the address between "email me a code" and the code form (never in a URL). */
const OTP_EMAIL_COOKIE = "bp_otp_email";

function appUrl(): string {
  return env().APP_URL ?? "http://localhost:3000";
}

async function findByEmail(email: string) {
  const [row] = await getDb().select().from(appUser).where(eq(appUser.email, email)).limit(1);
  return row;
}

/** Email + password sign-in; an uninvited or inactive user is signed straight out (03). */
export async function signIn(formData: FormData): Promise<void> {
  const parsed = credentialsSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/login?error=invalid");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) redirect("/login?error=invalid_credentials");

  const result = await completeSignIn(supabase, data.user);
  if (!result.ok) redirect(`/login?error=${result.reason}`);

  redirect("/");
}

/** Google sign-in (D3). Supabase returns the consent URL; the callback finishes it. */
export async function signInWithGoogle(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: new URL("/auth/callback", appUrl()).toString(),
      skipBrowserRedirect: true,
    },
  });
  if (error || !data.url) redirect("/login?error=oauth");

  redirect(data.url);
}

/**
 * Email a 6-digit code (D3). The address is checked against the invite
 * allowlist first, so an uninvited address is never mailed.
 */
export async function sendEmailCode(formData: FormData): Promise<void> {
  const parsed = emailSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/login?error=invalid");

  const row = await findByEmail(parsed.data.email);
  const outcome = checkInvite(row);
  if (!outcome.ok) redirect(`/login?error=${outcome.reason}`);

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: new URL("/auth/callback?flow=email", appUrl()).toString(),
    },
  });
  if (error) redirect("/login?error=code_send_failed");

  const store = await cookies();
  store.set(OTP_EMAIL_COOKIE, parsed.data.email, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: OTP_EXPIRY_SECONDS,
    secure: process.env.NODE_ENV === "production",
  });
  redirect("/login?sent=1");
}

/** Verify the emailed code and finish sign-in (03 § Sign-in). */
export async function verifyEmailCode(formData: FormData): Promise<void> {
  const parsed = codeSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/login?sent=1&error=invalid_code");

  const store = await cookies();
  const email = store.get(OTP_EMAIL_COOKIE)?.value;
  if (!email) redirect("/login?error=code_expired");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: parsed.data.code,
    type: "email",
  });
  if (error || !data.user) redirect("/login?sent=1&error=invalid_code");

  const result = await completeSignIn(supabase, data.user);
  store.delete(OTP_EMAIL_COOKIE);
  if (!result.ok) redirect(`/login?error=${result.reason}`);

  redirect("/");
}

/** Test sign-in: picks a seeded account (AUTH_MODE=test only, never on Vercel). */
export async function signInAs(formData: FormData): Promise<void> {
  if (env().AUTH_MODE !== "test") redirect("/login");

  const userId = z.uuid().safeParse(formData.get("userId"));
  if (!userId.success) redirect("/login?error=invalid");

  const [row] = await getDb().select().from(appUser).where(eq(appUser.id, userId.data)).limit(1);
  if (!row || !row.active) redirect("/login?error=not_invited");

  const store = await cookies();
  store.set(TEST_USER_COOKIE, row.id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === "production",
  });

  redirect("/");
}

export async function signOut(): Promise<void> {
  if (env().AUTH_MODE === "test") {
    (await cookies()).delete(TEST_USER_COOKIE);
    redirect("/login");
  }

  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** *Account → Change password* (D3). Disabled in test mode, which has no real account. */
export async function changePassword(formData: FormData): Promise<void> {
  await requireUser();

  if (env().AUTH_MODE === "test") redirect("/account/password?error=test_mode");

  const parsed = newPasswordSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/account/password?error=invalid");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });

  redirect(error ? "/account/password?error=failed" : "/account/password?changed=1");
}
