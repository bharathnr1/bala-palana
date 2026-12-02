import { NextResponse } from "next/server";

import { safeNextPath } from "@/lib/auth-redirect";
import { completeSignIn } from "@/server/auth/sign-in";
import { createSupabaseServerClient } from "@/server/auth/supabase";

/**
 * Finishes Google sign-in (D3): exchange the PKCE code for a session, then
 * apply the same invite allowlist as password and email-code sign-in.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const loginUrl = (error: string) => new URL(`/login?error=${error}`, url.origin);
  // The email magic link shares this route; its failures need their own copy.
  const flowError = url.searchParams.get("flow") === "email" ? "email_link" : "oauth";

  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("error")) {
    return NextResponse.redirect(loginUrl(flowError));
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    return NextResponse.redirect(loginUrl(flowError));
  }

  const result = await completeSignIn(supabase, data.user);
  if (!result.ok) {
    return NextResponse.redirect(loginUrl(result.reason));
  }

  const next = safeNextPath(url.searchParams.get("next"));
  return NextResponse.redirect(new URL(next, url.origin));
}
