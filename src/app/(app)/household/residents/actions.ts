"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildNewMember } from "@/domain/governance";
import { requirePublicEnv } from "@/lib/env";
import { requireMember } from "@/server/auth";
import { generateInviteToken, hashInviteToken, inviteUrl } from "@/server/invitations/token";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";

const week = () => new Date(Date.now() + 7 * 86_400_000).toISOString();

/** Proposes a new resident (D-046). Everyone living here must approve. */
export async function proposeNewMember(form: FormData): Promise<void> {
  const me = await requireMember();
  const built = buildNewMember({ email: String(form.get("email") ?? "").slice(0, 300), note: String(form.get("note") ?? "").slice(0, 400) });
  if (!built.ok) redirect(`/household/residents?error=${built.field}`);
  const v = (built as Extract<typeof built, { ok: true }>).value;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("propose_new_member", {
    p_household: me.householdId,
    p_email: v.email,
    p_note: v.note,
    p_expires_at: week(),
  });
  if (error) {
    const code = /already lives here/.test(error.message) ? "resident" : /already waiting/.test(error.message) ? "waiting" : /being set up/.test(error.message) ? "forming" : "failed";
    redirect(`/household/residents?error=${code}`);
  }
  redirect(`/household/decisions/${data as string}`);
}

export interface InviteLinkState {
  status: "idle" | "ready" | "error";
  link?: string;
  email?: string;
  message?: string;
}

/**
 * Creates a one-time invite link for an approved new resident (D-046). The link is shown once, to share by
 * hand; only its hash is stored and the app sends nothing. A new link replaces any earlier one.
 */
export async function createInviteLink(_prev: InviteLinkState, form: FormData): Promise<InviteLinkState> {
  await requireMember();
  const proposal = z.uuid().safeParse(form.get("proposalId"));
  if (!proposal.success) return { status: "error", message: "That didn't work. Please try again." };
  const token = generateInviteToken();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .rpc("issue_member_invitation", { p_proposal: proposal.data, p_token_hash: hashInviteToken(token) })
    .single<{ invitation_id: string; email: string; expires_at: string }>();
  if (error || !data) {
    const message = error && /already joined/.test(error.message) ? "They've already joined." : error && /approve first/.test(error.message) ? "Everyone has to approve first." : "That didn't work. Please try again.";
    return { status: "error", message };
  }
  // Sign-in never creates accounts (D-007), so the invited email needs one to receive a sign-in link.
  // This privileged call is limited to the one email the database just returned from an approved proposal,
  // after its membership check. It sends no email; an existing account is left as it is.
  const created = await createSupabaseAdminClient().auth.admin.createUser({ email: data.email, email_confirm: true });
  if (created.error && !/already|registered|exists/i.test(created.error.message)) {
    return { status: "error", message: "The link was made but their account couldn't be prepared. Please try again." };
  }
  return { status: "ready", link: inviteUrl(requirePublicEnv().NEXT_PUBLIC_APP_URL, token), email: data.email };
}
