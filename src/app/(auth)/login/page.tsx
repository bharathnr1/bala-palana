import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { AppLink as Link } from "@/components/app-link";

import { Alert } from "@/components/alert";
import { PasswordInput } from "@/components/password-input";
import { ThemeToggle } from "@/components/shell/theme-toggle";
import { SubmitButton } from "@/components/submit-button";
import { OTP_EXPIRY_SECONDS } from "@/lib/auth-constants";
import { env } from "@/lib/env";
import { strings } from "@/lib/strings";
import {
  sendEmailCode,
  signIn,
  signInAs,
  signInWithGoogle,
  verifyEmailCode,
} from "@/server/auth/actions";
import { getDb } from "@/server/db/client";
import { appUser } from "@/server/db/schema";

const ERROR_MESSAGES: Record<string, string> = {
  not_invited: strings.auth.notInvited,
  inactive: strings.auth.inactive,
  invalid_credentials: strings.auth.invalidCredentials,
  invalid: strings.errors.invalidForm,
  oauth: strings.auth.oauthError,
  email_link: strings.auth.emailLinkError,
  code_send_failed: strings.auth.codeSendFailed,
  invalid_code: strings.auth.invalidCode,
  code_expired: strings.auth.codeExpired,
};

export const metadata: Metadata = { title: strings.auth.title };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; sent?: string }>;
}) {
  const { error, sent } = await searchParams;
  const testMode = env().AUTH_MODE === "test";
  const showCodeForm = sent === "1";

  const testUsers = testMode
    ? await getDb()
        .select({ id: appUser.id, name: appUser.name, role: appUser.role })
        .from(appUser)
        .where(eq(appUser.active, true))
        .orderBy(asc(appUser.name))
    : [];

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">{strings.appName}</h1>
          <p className="text-muted-foreground">{strings.auth.title}</p>
        </div>
        <ThemeToggle />
      </div>

      {error ? (
        <Alert tone="error">{ERROR_MESSAGES[error] ?? strings.errors.unexpected}</Alert>
      ) : null}

      <form action={signIn} className="space-y-4">
        <div className="space-y-1">
          <label htmlFor="email" className="text-sm font-medium">
            {strings.auth.email}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            className="border-input bg-background h-11 w-full rounded-lg border px-3"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="password" className="text-sm font-medium">
            {strings.auth.password}
          </label>
          <PasswordInput id="password" name="password" autoComplete="current-password" />
        </div>

        <SubmitButton className="h-11 w-full" pendingChildren={strings.auth.signingIn}>
          {strings.auth.submit}
        </SubmitButton>
      </form>

      <div className="text-muted-foreground flex items-center gap-3 text-sm">
        <span className="bg-border h-px flex-1" />
        <span>{strings.auth.orDivider}</span>
        <span className="bg-border h-px flex-1" />
      </div>

      <form action={signInWithGoogle}>
        <SubmitButton
          variant="outline"
          className="h-11 w-full"
          pendingChildren={strings.auth.signingIn}
        >
          {strings.auth.googleSignIn}
        </SubmitButton>
      </form>

      {showCodeForm ? (
        <form action={verifyEmailCode} className="space-y-4">
          <p className="text-muted-foreground text-sm">
            {strings.auth.codeSent(OTP_EXPIRY_SECONDS / 60)}
          </p>
          <div className="space-y-1">
            <label htmlFor="code" className="text-sm font-medium">
              {strings.auth.codeLabel}
            </label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              minLength={6}
              maxLength={10}
              required
              className="border-input bg-background h-11 w-full rounded-lg border px-3"
            />
          </div>
          <SubmitButton className="h-11 w-full" pendingChildren={strings.auth.verifyingCode}>
            {strings.auth.verifyCode}
          </SubmitButton>
          <Link href="/login" className="text-sm underline underline-offset-4">
            {strings.auth.useDifferentEmail}
          </Link>
        </form>
      ) : (
        <form action={sendEmailCode} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="code-email" className="text-sm font-medium">
              {strings.auth.email}
            </label>
            <input
              id="code-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              className="border-input bg-background h-11 w-full rounded-lg border px-3"
            />
            <p className="text-muted-foreground text-sm">{strings.auth.emailCodeHint}</p>
          </div>
          <SubmitButton
            variant="outline"
            className="h-11 w-full"
            pendingChildren={strings.auth.sendingCode}
          >
            {strings.auth.emailCodeTitle}
          </SubmitButton>
        </form>
      )}

      <p className="text-muted-foreground text-sm">{strings.auth.noSignUpHint}</p>

      <Link href="/help" className="text-sm underline underline-offset-4">
        {strings.help.needHelpSigningIn}
      </Link>

      {testMode ? (
        <section className="border-border space-y-2 border-t pt-4">
          <h2 className="text-sm font-semibold">{strings.auth.testModeTitle}</h2>
          <p className="text-muted-foreground text-sm">{strings.auth.testModeHint}</p>
          <ul className="space-y-2">
            {testUsers.map((user) => (
              <li key={user.id}>
                <form action={signInAs}>
                  <input type="hidden" name="userId" value={user.id} />
                  <SubmitButton
                    variant="outline"
                    className="h-11 w-full justify-start"
                    pendingChildren={`${user.name} · ${strings.auth.signingIn}`}
                  >
                    {user.name} · {user.role}
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
