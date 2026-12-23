"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentUser } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface AcceptState {
  status: "idle" | "error";
  message?: string;
}

const Input = z.object({
  token: z.string().min(20).max(200),
  displayName: z.string().trim().min(1, "Pick a name the others will recognise").max(40),
  membership: z.literal("on", { error: "Membership must be accepted separately" }),
  privacy: z.literal("on", { error: "Please read and accept the privacy notice" }),
});

const FRIENDLY: Record<string, string> = {
  "invitation is not valid": "This invitation has already been used or withdrawn.",
  "invitation has expired": "This invitation has expired. Ask the household for a new one.",
  "invitation was issued to a different email": "This invitation was sent to a different email address than the one you signed in with.",
  "membership has not been approved by the household": "The household hasn't approved this membership yet. Silence isn't consent — not even here.",
};

/** BR-GOV-02: membership and privacy notice are accepted as separate, explicit consents. */
export async function acceptInvitation(_prev: AcceptState, form: FormData): Promise<AcceptState> {
  const parsed = Input.safeParse({
    token: form.get("token"),
    displayName: form.get("displayName"),
    membership: form.get("membership"),
    privacy: form.get("privacy"),
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the form" };
  if (!(await currentUser())) redirect(`/login?next=/invite/${encodeURIComponent(parsed.data.token)}`);

  const supabase = await createSupabaseServerClient();
  const { data: householdId, error } = await supabase.rpc("accept_invitation", {
    raw_token: parsed.data.token,
    display_name: parsed.data.displayName,
  });
  if (error) return { status: "error", message: FRIENDLY[error.message] ?? "We couldn't accept this invitation." };

  const user = await currentUser();
  const { error: consentError } = await supabase.from("consent_records").insert({
    household_id: householdId,
    user_id: user!.userId,
    kind: "privacy_notice",
    document_version: "v1",
  });
  if (consentError) return { status: "error", message: "Joined, but the privacy consent wasn't saved. Please retry from Profile." };
  redirect("/");
}
