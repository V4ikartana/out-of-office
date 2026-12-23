"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AI_CONSENT_VERSION } from "@/domain/ai";
import { requireMember } from "@/server/auth";
import { confirmDraft as confirmOne, type ConfirmOutcome } from "@/server/ai/confirm";
import { runTurn } from "@/server/ai/gateway";
import { createSupabaseServerClient } from "@/server/supabase/server";

const back = (q: string): never => redirect(`/intern?${q}#latest`);

export async function sendToIntern(form: FormData): Promise<void> {
  const me = await requireMember();
  const r = await runTurn(me, String(form.get("text") ?? ""));
  if (!r.ok) back(`error=${r.code}`);
  back("sent=1");
}

type Outcome = ConfirmOutcome;

const ERROR_FOR: Record<Exclude<Outcome, "executed">, string> = { expired: "error=expired", failed: "error=failed", draft: "error=draft" };

export async function confirmDraft(form: FormData): Promise<void> {
  const me = await requireMember();
  const id = z.uuid().safeParse(form.get("proposalId"));
  const token = z.string().min(10).max(200).safeParse(form.get("token"));
  if (!id.success || !token.success) back("error=draft");
  const r = await confirmOne(me, id.data!, token.data!, false);
  back(r === "executed" ? "confirmed=1" : ERROR_FOR[r]);
}

const Pairs = z.array(z.object({ id: z.uuid(), token: z.string().min(10).max(200) })).min(2).max(8);

/** "Confirm all" for a reply's quiet drafts: each still runs on its own, in order. */
export async function confirmAllDrafts(form: FormData): Promise<void> {
  const me = await requireMember();
  const ids = form.getAll("proposalId").map(String);
  const tokens = form.getAll("token").map(String);
  const pairs = Pairs.safeParse(ids.map((id, i) => ({ id, token: tokens[i] })));
  if (!pairs.success || ids.length !== tokens.length) back("error=draft");
  let done = 0;
  let firstProblem: Exclude<Outcome, "executed"> | null = null;
  for (const { id, token } of pairs.data!) {
    const r = await confirmOne(me, id, token, true);
    if (r === "executed") done++;
    else firstProblem ??= r;
  }
  back(firstProblem ? (done ? `confirmed=${done}&${ERROR_FOR[firstProblem]}` : ERROR_FOR[firstProblem]) : `confirmed=${done}`);
}

export async function cancelDraft(form: FormData): Promise<void> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("proposalId"));
  if (!id.success) back("error=draft");
  const supabase = await createSupabaseServerClient();
  await supabase.rpc("cancel_action_proposal", { p_id: id.data });
  back("cancelled=1");
}

export async function setInternConsent(form: FormData): Promise<void> {
  const me = await requireMember();
  const on = form.get("on") === "1";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_ai_consent", {
    p_household: me.householdId,
    p_on: on,
    p_version: AI_CONSENT_VERSION,
  });
  redirect(`/intern?${error ? "error=failed" : on ? "on=1" : "off=1"}`);
}

export async function deleteInternHistory(): Promise<void> {
  const me = await requireMember();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_my_ai_history", {
    p_household: me.householdId,
  });
  redirect(`/intern?${error ? "error=failed" : "deleted=1"}`);
}
