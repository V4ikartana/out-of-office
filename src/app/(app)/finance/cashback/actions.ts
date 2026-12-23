"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  buildCashbackCredit,
  buildCashbackReversal,
  buildExpectedCashback,
  paiseToInput,
  type CashbackField,
} from "@/domain/finance";
import { requireMember } from "@/server/auth";
import { cashbackContext } from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * Cashback writes (FSD §5.3). Each form re-runs the same pure builder the browser used, against
 * fresh server data, then calls one RPC. Credits and claw-backs carry an idempotency key made when
 * the form opened, so a double tap books once. Only the person who got the reward acts (D-022).
 */

export interface CashbackState {
  status: "idle" | "error";
  errors?: { field: CashbackField; message: string }[];
}

const RPC_MESSAGES: [RegExp, string][] = [
  [
    /function .* does not exist|reject_cashback/i,
    "Cashback needs a database update that hasn't been applied yet. Nothing was saved.",
  ],
  [
    /only the person/i,
    "Only the person who received this cashback can change it.",
  ],
  [/duplicate key|unique/i, "You've already added cashback on this expense."],
  [
    /out of range|exceeds/i,
    "That would take cashback past the expense amount.",
  ],
  [/reversed/i, "This expense was reversed, so it can't carry cashback."],
  [
    /clawed back instead/i,
    "Some of this was credited already. Use “Clawed back” instead.",
  ],
];

function friendly(message: string): string {
  return (
    RPC_MESSAGES.find(([re]) => re.test(message))?.[1] ??
    "We couldn't save the cashback. Nothing changed; please try again."
  );
}

const fail = (message: string): CashbackState => ({
  status: "error",
  errors: [{ field: "form", message }],
});
const UNREADABLE = "This form couldn't be read. Reload and try again.";
const uuid = z.uuid();

const AddInput = z.object({
  expenseId: uuid,
  formId: uuid,
  program: z.string().max(200),
  mode: z.enum(["amount", "percent"]),
  value: z.string().max(32),
  arrived: z.enum(["yes", "no"]),
});

export async function addCashback(
  _prev: CashbackState,
  form: FormData,
): Promise<CashbackState> {
  const me = await requireMember();
  const parsed = AddInput.safeParse({
    expenseId: form.get("expenseId"),
    formId: form.get("formId"),
    program: form.get("program") ?? "",
    mode: form.get("mode"),
    value: form.get("value"),
    arrived: form.get("arrived") === "yes" ? "yes" : "no",
  });
  if (!parsed.success) return fail(UNREADABLE);
  const { expenseId, formId, arrived, ...input } = parsed.data;

  const ctx = await cashbackContext(me.householdId, expenseId);
  if (!ctx) return fail("That expense isn't in your household.");
  const result = buildExpectedCashback(input, {
    meId: me.userId,
    expense: ctx.expense,
    existingRecipientIds: ctx.rewards.map((r) => r.recipientId),
  });
  if (!result.ok) return { status: "error", errors: result.errors };

  const supabase = await createSupabaseServerClient();
  const { data: rewardId, error } = await supabase.rpc("register_cashback", {
    p_expense: expenseId,
    p_recipient: me.userId,
    p_program: result.reward.program,
    p_rate_bp: result.reward.rateBp,
    p_expected: result.reward.expectedPaise,
  });
  if (error) return fail(friendly(error.message));

  if (arrived === "yes") {
    // Already in the account: book it straight away (a second, idempotent RPC; if it fails the
    // reward simply stays "expected" and can be confirmed from the expense).
    const credit = buildCashbackCredit(
      { amount: paiseToInput(result.reward.expectedPaise) },
      {
        meId: me.userId,
        reward: {
          id: rewardId as string,
          recipientId: me.userId,
          creditedPaise: 0,
          status: "expected",
        },
        expense: ctx.expense,
      },
    );
    if (!credit.ok) return { status: "error", errors: credit.errors };
    const { error: bookError } = await supabase.rpc("book_cashback", {
      p_reward: rewardId,
      p_delta: credit.delta,
      p_entries: credit.entries,
      p_idempotency_key: `cashback:${formId}`,
      p_note: "Cashback credited",
    });
    if (bookError) {
      return fail(
        `Saved as expected, but confirming it failed: ${friendly(bookError.message)} Try “Confirm it arrived” on the expense.`,
      );
    }
    redirect(`/finance/expenses/${expenseId}?cashback=credited`);
  }
  redirect(`/finance/expenses/${expenseId}?cashback=added`);
}

const BookInput = z.object({
  expenseId: uuid,
  rewardId: uuid,
  formId: uuid,
  amount: z.string().max(32),
  direction: z.enum(["credit", "clawback"]),
});

export async function bookCashback(
  _prev: CashbackState,
  form: FormData,
): Promise<CashbackState> {
  const me = await requireMember();
  const parsed = BookInput.safeParse({
    expenseId: form.get("expenseId"),
    rewardId: form.get("rewardId"),
    formId: form.get("formId"),
    amount: form.get("amount"),
    direction: form.get("direction"),
  });
  if (!parsed.success) return fail(UNREADABLE);
  const { expenseId, rewardId, formId, amount, direction } = parsed.data;

  const ctx = await cashbackContext(me.householdId, expenseId);
  const reward = ctx?.rewards.find((r) => r.id === rewardId);
  if (!ctx || !reward) return fail("That cashback isn't on this expense.");
  const build =
    direction === "credit" ? buildCashbackCredit : buildCashbackReversal;
  const result = build(
    { amount },
    { meId: me.userId, reward, expense: ctx.expense },
  );
  if (!result.ok) return { status: "error", errors: result.errors };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("book_cashback", {
    p_reward: rewardId,
    p_delta: result.delta,
    p_entries: result.entries,
    p_idempotency_key: `cashback:${formId}`,
    p_note:
      direction === "credit"
        ? "Cashback credited"
        : "Cashback clawed back by the card issuer",
  });
  if (error) return fail(friendly(error.message));
  redirect(
    `/finance/expenses/${expenseId}?cashback=${direction === "credit" ? "credited" : "clawed"}`,
  );
}

const RejectInput = z.object({ expenseId: uuid, rewardId: uuid });

export async function rejectCashback(
  _prev: CashbackState,
  form: FormData,
): Promise<CashbackState> {
  const me = await requireMember();
  const parsed = RejectInput.safeParse({
    expenseId: form.get("expenseId"),
    rewardId: form.get("rewardId"),
  });
  if (!parsed.success) return fail(UNREADABLE);
  const ctx = await cashbackContext(me.householdId, parsed.data.expenseId);
  const reward = ctx?.rewards.find((r) => r.id === parsed.data.rewardId);
  if (!reward) return fail("That cashback isn't on this expense.");
  if (reward.recipientId !== me.userId)
    return fail("Only the person who received this cashback can change it.");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("reject_cashback", {
    p_reward: reward.id,
  });
  if (error) return fail(friendly(error.message));
  redirect(`/finance/expenses/${parsed.data.expenseId}?cashback=rejected`);
}
