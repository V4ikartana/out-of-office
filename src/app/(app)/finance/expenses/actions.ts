"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  SPLIT_METHODS,
  buildExpenseDraft,
  canReverseExpense,
  expenseRpcPayload,
  likelyDuplicate,
  type ExpenseFormError,
} from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { requireMember } from "@/server/auth";
import {
  activeResidents,
  expenseDetail,
  expensesNear,
  householdResidents,
} from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface ExpenseActionState {
  status: "idle" | "error" | "duplicate";
  errors?: ExpenseFormError[];
  /** A likely duplicate (FSD §5.2). Nothing was saved; "Save anyway" resubmits with notDuplicate=1. */
  duplicate?: { id: string; title: string; expenseDate: string; totalPaise: number };
}

const str = (max: number) => z.string().max(max);
const memberMap = z.record(z.string().max(64), str(32));

/** Shape check only; the domain builder does the real validation (same code as the live preview). */
const FormPayload = z.object({
  id: str(64),
  title: str(200),
  category: str(40),
  expenseDate: str(10),
  amount: str(32),
  payerId: str(64),
  multiPayer: z.boolean(),
  payerAmounts: memberMap,
  method: z.enum(SPLIT_METHODS.map((m) => m.method) as [string, ...string[]]),
  participants: z.array(str(64)).max(12),
  values: memberMap,
  items: z
    .array(
      z.object({
        label: str(120),
        amount: str(32),
        participants: z.array(str(64)).max(12),
      }),
    )
    .max(50),
  notes: str(2000),
});

/** Database errors in plain words. Unknown errors get a generic message; nothing technical leaks. */
const RPC_MESSAGES: [RegExp, string][] = [
  [/people agreed for it/, "A recurring bill is split between the people agreed for it. Tick exactly those people."],
  [/already settled/, "This bill has already been paid or skipped."],
  [
    /personal expense/,
    "Only the person who paid benefits, so this is a personal expense. Personal expenses aren't added to the shared ledger; save it under My month → Private expenses instead.",
  ],
  [
    /active residents/,
    "Someone in this expense is no longer a resident. Reload and try again.",
  ],
  [/future/, "The date can't be in the future."],
  [/add up to/, "The numbers don't add up. Reload and try again."],
  [/not a member|42501/, "You're not a member of this household."],
  [
    /not already on an expense|listed twice/,
    "Some of these grocery items are already on an expense, or were put back on the list. Go back to Groceries and tick them again.",
  ],
  [
    /duplicate key/,
    "This expense was already saved. Check the list before adding it again.",
  ],
];

function friendly(message: string): string {
  return (
    RPC_MESSAGES.find(([re]) => re.test(message))?.[1] ??
    "We couldn't save this expense. Nothing was added; please try again."
  );
}

export async function postExpense(
  _prev: ExpenseActionState,
  form: FormData,
): Promise<ExpenseActionState> {
  const me = await requireMember();
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("payload") ?? ""));
  } catch {
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };
  }
  const parsed = FormPayload.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };
  }

  const residents = activeResidents(await householdResidents(me.householdId));
  const result = buildExpenseDraft(
    parsed.data as Parameters<typeof buildExpenseDraft>[0],
    {
      memberIds: residents.map((r) => r.userId),
      today: istToday(new Date()),
    },
  );
  if (!result.ok) return { status: "error", errors: result.errors };

  // Bought grocery items to link (FSD §6.2). The database checks they're bought, shared and unlinked.
  let groceryItems: string[] = [];
  const rawItems = form.get("groceryItems");
  if (rawItems) {
    try {
      const ids = z
        .array(z.uuid())
        .max(50)
        .safeParse(JSON.parse(String(rawItems)));
      if (!ids.success) throw new Error("bad");
      groceryItems = ids.data;
    } catch {
      return {
        status: "error",
        errors: [
          {
            field: "form",
            message: "This form couldn't be read. Reload and try again.",
          },
        ],
      };
    }
  }

  const billInstance = z.uuid().safeParse(form.get("billInstance") ?? undefined);
  const amends = z.uuid().safeParse(form.get("amends") ?? undefined);
  if (amends.success) {
    const reason = String(form.get("reason") ?? "").trim();
    if (!reason || reason.length > 280)
      return { status: "error", errors: [{ field: "form", message: "Say what changed, in up to 280 characters." }] };
    if (containsCardNumber(reason)) return { status: "error", errors: [{ field: "form", message: CARD_NUMBER_MESSAGE }] };
    const sb = await createSupabaseServerClient();
    const { data: newId, error: aErr } = await sb.rpc("amend_expense", {
      p_expense: amends.data,
      p_reason: reason,
      p_payload: expenseRpcPayload(result.draft),
      p_idempotency_key: `amend:${amends.data}`,
    });
    if (aErr)
      return {
        status: "error",
        errors: [
          {
            field: "form",
            message: /linked/.test(aErr.message)
              ? "This expense is linked to groceries, a bill, staff, a repair or move-in. Reverse it there and add it again."
              : /already reversed/.test(aErr.message)
                ? "That expense was already reversed, so it can't be edited."
                : /cashback/.test(aErr.message)
                  ? "Reverse the credited cashback on this expense first."
                  : friendly(aErr.message),
          },
        ],
      };
    redirect(`/finance/expenses/${newId as string}?edited=1`);
  }

  if (form.get("notDuplicate") !== "1") {
    const d = result.draft;
    const match = likelyDuplicate(
      {
        id: d.id,
        expenseDate: d.expenseDate,
        totalPaise: d.total,
        category: d.category ?? "general",
        payerIds: d.payers.map((p) => p.memberId),
      },
      await expensesNear(me.householdId, d.expenseDate),
    );
    if (match)
      return {
        status: "duplicate",
        duplicate: { id: match.id, title: match.title, expenseDate: match.expenseDate, totalPaise: match.totalPaise },
      };
  }

  const supabase = await createSupabaseServerClient();
  // The id is generated when the form opens, so a double tap or a retry returns the same expense (FSD §2.5).
  const key = `expense:${result.draft.id}`;
  const { error } = billInstance.success
    ? await supabase.rpc("post_bill_expense", {
        p_household: me.householdId,
        p_payload: expenseRpcPayload(result.draft),
        p_idempotency_key: key,
        p_instance: billInstance.data,
      })
    : groceryItems.length
    ? await supabase.rpc("post_grocery_expense", {
        p_household: me.householdId,
        p_payload: expenseRpcPayload(result.draft),
        p_idempotency_key: key,
        p_items: groceryItems,
      })
    : await supabase.rpc("post_expense", {
        p_household: me.householdId,
        p_payload: expenseRpcPayload(result.draft),
        p_idempotency_key: key,
      });
  if (error)
    return {
      status: "error",
      errors: [{ field: "form", message: friendly(error.message) }],
    };
  redirect(`/finance/expenses/${result.draft.id}?added=1`);
}

export interface ReverseState {
  status: "idle" | "error";
  message?: string;
}

const ReverseInput = z.object({
  expenseId: z.uuid(),
  reason: z
    .string()
    .trim()
    .min(1, "Say why, so the others know.")
    .max(280, "Keep the reason under 280 characters."),
});

/** BR-FIN-04 / D-004: a posted expense is never edited; reversing posts an exact negation journal. */
export async function reverseExpense(
  _prev: ReverseState,
  form: FormData,
): Promise<ReverseState> {
  const me = await requireMember();
  const parsed = ReverseInput.safeParse({
    expenseId: form.get("expenseId"),
    reason: form.get("reason"),
  });
  if (!parsed.success)
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Check the form.",
    };
  if (containsCardNumber(parsed.data.reason))
    return { status: "error", message: CARD_NUMBER_MESSAGE };

  const expense = await expenseDetail(me.householdId, parsed.data.expenseId);
  if (!expense)
    return {
      status: "error",
      message: "This expense doesn't exist or isn't visible to you.",
    };
  if (expense.status === "reversed")
    redirect(`/finance/expenses/${expense.id}`);
  if (!canReverseExpense(expense, me.userId)) {
    return {
      status: "error",
      message:
        "Only someone who paid for or shares this expense can reverse it.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("reverse_expense", {
    p_expense: expense.id,
    p_reason: parsed.data.reason,
    // One reversal per expense; a retry returns the same journal.
    p_idempotency_key: `reverse:${expense.id}`,
  });
  if (error) {
    const message = /cashback/.test(error.message)
      ? "Reverse the credited cashback on this expense first."
      : "We couldn't reverse this expense. Nothing changed; please try again.";
    return { status: "error", message };
  }
  redirect(`/finance/expenses/${expense.id}?reversed=1`);
}
