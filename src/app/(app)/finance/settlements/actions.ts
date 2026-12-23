"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildSettlement, type SettlementField } from "@/domain/finance";
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { requireMember } from "@/server/auth";
import { activeResidents, householdBalances, householdResidents, householdSettlements } from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface RecordState {
  status: "idle" | "error";
  errors?: { field: SettlementField; message: string }[];
}

const RecordInput = z.object({
  id: z.string().max(64),
  toId: z.string().max(64),
  amount: z.string().max(32),
  method: z.string().max(20),
  reference: z.string().max(200),
});

/** The payer records a payment. Balances don't move until the recipient confirms (FSD §5.4.2). */
export async function recordSettlement(_prev: RecordState, form: FormData): Promise<RecordState> {
  const me = await requireMember();
  const parsed = RecordInput.safeParse({
    id: form.get("id"),
    toId: form.get("toId"),
    amount: form.get("amount"),
    method: form.get("method"),
    reference: form.get("reference") ?? "",
  });
  if (!parsed.success) return { status: "error", errors: [{ field: "form", message: "This form couldn't be read. Reload and try again." }] };

  const [residents, { plan }] = await Promise.all([householdResidents(me.householdId), householdBalances(me.householdId)]);
  const result = buildSettlement(parsed.data, {
    meId: me.userId,
    memberIds: activeResidents(residents).map((r) => r.userId),
    plan,
  });
  if (!result.ok) return { status: "error", errors: result.errors };

  const s = result.settlement;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("record_settlement", {
    p_household: me.householdId,
    p_to: s.toId,
    p_amount: s.amount,
    p_method: s.method,
    p_reference: s.reference,
    // Generated when the form opened: a double tap or retry returns the same payment.
    p_idempotency_key: `settlement:${s.id}`,
  });
  if (error) {
    const message = /resident/.test(error.message)
      ? "That person is no longer a resident."
      : "We couldn't record this payment. Nothing was saved; please try again.";
    return { status: "error", errors: [{ field: "form", message }] };
  }
  redirect("/finance/settlements?recorded=1");
}

export interface RespondState {
  status: "idle" | "error";
  message?: string;
}

const RespondInput = z.discriminatedUnion("decision", [
  z.object({ settlementId: z.uuid(), decision: z.literal("confirm") }),
  z.object({
    settlementId: z.uuid(),
    decision: z.literal("dispute"),
    reason: z.string().trim().min(1, "Say what's off, so they can sort it out.").max(280, "Keep it under 280 characters."),
  }),
]);

/** Only the recipient confirms (books the journal once) or disputes (no ledger effect). */
export async function respondToSettlement(_prev: RespondState, form: FormData): Promise<RespondState> {
  const me = await requireMember();
  const parsed = RespondInput.safeParse({
    settlementId: form.get("settlementId"),
    decision: form.get("decision"),
    reason: form.get("reason") ?? undefined,
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Check the form." };
  if (parsed.data.decision === "dispute" && containsCardNumber(parsed.data.reason)) {
    return { status: "error", message: CARD_NUMBER_MESSAGE };
  }

  const mine = (await householdSettlements(me.householdId)).find((s) => s.id === parsed.data.settlementId);
  if (!mine || mine.toUser !== me.userId) return { status: "error", message: "Only the person who received a payment can confirm it." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("confirm_settlement", {
    p_settlement: parsed.data.settlementId,
    p_confirm: parsed.data.decision === "confirm",
    p_reason: parsed.data.decision === "dispute" ? parsed.data.reason : null,
  });
  if (error) {
    const message = /cancelled/.test(error.message)
      ? "The payer withdrew this payment."
      : "We couldn't save your answer. Nothing changed; please try again.";
    return { status: "error", message };
  }
  redirect(`/finance/settlements?${parsed.data.decision === "confirm" ? "confirmed" : "disputed"}=1`);
}

const WithdrawInput = z.object({ settlementId: z.uuid() });

/** The payer withdraws a payment before it's confirmed (migration 0005). */
export async function withdrawSettlement(_prev: RespondState, form: FormData): Promise<RespondState> {
  const me = await requireMember();
  const parsed = WithdrawInput.safeParse({ settlementId: form.get("settlementId") });
  if (!parsed.success) return { status: "error", message: "Check the form." };

  const mine = (await householdSettlements(me.householdId)).find((s) => s.id === parsed.data.settlementId);
  if (!mine || mine.fromUser !== me.userId) return { status: "error", message: "Only the person who paid can withdraw a payment." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("withdraw_settlement", { p_settlement: parsed.data.settlementId });
  if (error) {
    const message = /confirmed/.test(error.message)
      ? "It's already been confirmed, so it can't be withdrawn."
      : /Could not find the function/.test(error.message)
        ? "Withdrawing isn't available yet: the database update for it hasn't been applied."
        : "We couldn't withdraw this payment. Nothing changed; please try again.";
    return { status: "error", message };
  }
  redirect("/finance/settlements?withdrawn=1");
}
