"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/server/auth";
import { confirmDraft } from "@/server/ai/confirm";
import { createSupabaseServerClient } from "@/server/supabase/server";

const Form = z.object({ proposalId: z.uuid(), token: z.string().min(10).max(200) });

/** Confirm an AI agent's draft (D-081): the same signed-token check and single run as the Intern's drafts. */
export async function confirmAgentDraft(form: FormData): Promise<void> {
  const me = await requireMember();
  const f = Form.safeParse({ proposalId: form.get("proposalId"), token: form.get("token") });
  if (!f.success) redirect("/profile/agents?error=failed");
  const outcome = await confirmDraft(me, f.data.proposalId, f.data.token);
  redirect(`/profile/agents/drafts/${f.data.proposalId}?${outcome === "executed" ? "done=1" : `error=${outcome}`}`);
}

export async function cancelAgentDraft(form: FormData): Promise<void> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("proposalId"));
  if (!id.success) redirect("/profile/agents?error=failed");
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("cancel_action_proposal", { p_id: id.data });
  redirect(`/profile/agents/drafts/${id.data}?cancelled=1`);
}
