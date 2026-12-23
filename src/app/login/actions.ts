"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { normaliseSignInCode } from "@/lib/sign-in";
import { safeNextPath } from "@/lib/safe-redirect";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface LoginState {
  status: "idle" | "sent" | "error";
  message?: string;
  /** Kept after a code is sent, so the code step knows which address it belongs to. */
  email?: string;
}

const Email = z.email().max(254);

/**
 * Invite-only magic link. shouldCreateUser:false means this form can never create an account;
 * accounts only exist through invitations (BR-GOV-02). The response is the same whether or not
 * the email has an account, so the form can't be used to discover who lives here.
 */
export async function requestMagicLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = Email.safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!parsed.success) return { status: "error", message: "That doesn't look like an email address." };
  const next = safeNextPath(String(form.get("next") ?? ""), "/");
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? `https://${(await headers()).get("host")}`;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}` },
  });
  // Rate limits are real failures worth surfacing; "user not found" is deliberately not.
  if (error && error.status === 429) {
    return { status: "error", message: "Too many requests. Even the interns need a break — try again in a minute." };
  }
  return {
    status: "sent",
    email: parsed.data,
    message:
      "If that address belongs to a resident, an email is on its way with a sign-in code. Type it below: it works right here, including in the iPhone app.",
  };
}

/**
 * Sign in with the code from the email, typed into this page (D-049). Unlike a link, it never
 * leaves the app, so it works in the iPhone Home Screen app. Wrong or expired codes get one
 * message that doesn't say whether the address has an account.
 */
export async function verifySignInCode(prev: LoginState, form: FormData): Promise<LoginState> {
  const email = Email.safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  const code = normaliseSignInCode(String(form.get("code") ?? ""));
  if (!email.success) return { status: "idle" };
  if (!code) return { ...prev, status: "sent", email: email.data, message: "The code is the 6 to 10 digits in the email." };
  const next = safeNextPath(String(form.get("next") ?? ""), "/");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.verifyOtp({ email: email.data, token: code, type: "email" });
  if (error) {
    return {
      status: "sent",
      email: email.data,
      message:
        error.status === 429
          ? "Too many tries. Wait a minute, then try again."
          : "That code didn't work or has expired. Check it, or ask for a new one.",
    };
  }
  redirect(next);
}
