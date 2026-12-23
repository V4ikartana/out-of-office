"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildHouseRules } from "@/domain/governance";
import { istToday } from "@/lib/dates";
import {
  CARD_NUMBER_MESSAGE,
  ID_NUMBER_MESSAGE,
  containsCardNumber,
  containsIdNumber,
} from "@/lib/sensitive";
import { requireMember } from "@/server/auth";
import { decisions } from "@/server/governance";
import { createSupabaseServerClient } from "@/server/supabase/server";

const back = (id: string, q: string): never =>
  redirect(`/household/decisions/${id}?${q}`);

/** Approve or reject the exact version on screen (bound to its payload hash). */
export async function voteOnDecision(form: FormData): Promise<void> {
  const me = await requireMember();
  const id = z.uuid().safeParse(form.get("proposalId"));
  const response = z
    .enum(["approve", "reject"])
    .safeParse(form.get("response"));
  const hash = z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .safeParse(form.get("payloadHash"));
  if (!id.success) redirect("/household/decisions");
  if (!response.success || !hash.success) back(id.data, "error=failed");
  const comment = String(form.get("comment") ?? "")
    .trim()
    .slice(0, 500);
  if (response.data === "reject" && comment.length < 3)
    back(id.data, "error=comment");
  if (comment && (containsCardNumber(comment) || containsIdNumber(comment)))
    back(id.data, "error=sensitive");
  const d = (await decisions(me.householdId)).find((x) => x.id === id.data);
  if (!d || !d.required.includes(me.userId)) back(id.data, "error=notyours");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("respond_to_proposal", {
    p_id: id.data,
    p_response: response.data!,
    p_payload_hash: hash.data!,
    p_comment: comment || null,
  });
  if (error)
    back(
      id.data,
      /changed since/.test(error.message)
        ? "error=stale"
        : /propose again|no longer/.test(error.message)
          ? "error=apply"
          : /expired|not open|deadline/.test(error.message)
            ? "error=closed"
            : "error=failed",
    );
  back(id.data, "voted=1");
}

export async function withdrawDecision(form: FormData): Promise<void> {
  await requireMember();
  const id = z.uuid().safeParse(form.get("proposalId"));
  if (!id.success) redirect("/household/decisions");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("withdraw_proposal", { p_id: id.data });
  back(
    id.data,
    error
      ? /only the person/.test(error.message)
        ? "error=notproposer"
        : "error=failed"
      : "withdrawn=1",
  );
}

// ── House rules ──────────────────────────────────────────────────────────────
export interface RulesFormState {
  status: "idle" | "error";
  message?: string;
}

export async function proposeRules(
  _prev: RulesFormState,
  form: FormData,
): Promise<RulesFormState> {
  const me = await requireMember();
  const r = buildHouseRules(
    {
      body: String(form.get("body") ?? "").slice(0, 25_000),
      effectiveFrom: String(form.get("effectiveFrom") ?? "").slice(0, 10),
      note: String(form.get("note") ?? "").slice(0, 2000),
    },
    { today: istToday(new Date()) },
  );
  if (!r.ok) return { status: "error", message: r.message };
  const days = Number(form.get("days") ?? 7);
  const deadline = Number.isInteger(days) && days >= 1 && days <= 30 ? days : 7;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("propose_house_rules", {
    p_household: me.householdId,
    p_payload: r.payload,
    p_note: r.note,
    p_expires_at: new Date(Date.now() + deadline * 86_400_000).toISOString(),
  });
  if (error) {
    const message = /already an open/.test(error.message)
      ? "There's already an open house rules proposal. Answer or withdraw that one first."
      : /already the current/.test(error.message)
        ? "That's the same as the current rules. Change something first."
        : /ID numbers/.test(error.message)
          ? ID_NUMBER_MESSAGE
          : /card/.test(error.message)
            ? CARD_NUMBER_MESSAGE
            : "We couldn't propose that. Nothing changed; please try again.";
    return { status: "error", message };
  }
  redirect(`/household/decisions/${data as string}?proposed=1`);
}

export async function acceptRules(form: FormData): Promise<void> {
  const me = await requireMember();
  const version = z.coerce.number().int().min(1).safeParse(form.get("version"));
  if (!version.success) redirect("/household/rules");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("accept_house_rules", {
    p_household: me.householdId,
    p_version: version.data,
  });
  redirect(`/household/rules?${error ? "error=accept" : "accepted=1"}`);
}
