import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { callbackFailed } from "@/lib/sign-in";
import { safeNextPath } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/server/supabase/server";

const OTP_TYPES: EmailOtpType[] = ["magiclink", "email", "invite", "signup", "recovery", "email_change"];

/**
 * Magic-link landing. Supports both the token_hash email template (recommended for SSR)
 * and the PKCE ?code= flow. On failure, back to /login with a generic error.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const next = safeNextPath(url.searchParams.get("next"), "/");
  if (callbackFailed(url.searchParams)) {
    // Expired or already used. Supabase's text is not echoed.
    const res = NextResponse.redirect(new URL("/login?error=link", url.origin));
    res.headers.set("Cache-Control", "no-store");
    return res;
  }
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const code = url.searchParams.get("code");
  const supabase = await createSupabaseServerClient();

  let ok = false;
  if (tokenHash && type && OTP_TYPES.includes(type)) {
    ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
  } else if (code) {
    ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
  }

  const dest = new URL(ok ? next : "/login?error=link", url.origin);
  const res = NextResponse.redirect(dest);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
