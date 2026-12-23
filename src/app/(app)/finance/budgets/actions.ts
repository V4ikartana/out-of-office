"use server";
import { redirect } from "next/navigation";
import { buildBudget } from "@/domain/finance";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

const back = (form: FormData) => {
  const m = String(form.get("month") ?? "");
  return /^\d{4}-\d{2}$/.test(m) ? `/finance/budgets?month=${m}&` : "/finance/budgets?";
};

export async function saveBudget(form: FormData): Promise<void> {
  const me = await requireMember();
  const built = buildBudget({ category: String(form.get("category") ?? ""), amount: String(form.get("amount") ?? "").slice(0, 20) });
  if (!built.ok) redirect(`${back(form)}error=${built.field}`);
  const b = (built as Extract<typeof built, { ok: true }>).budget;
  const supabase = await createSupabaseServerClient();
  if (form.get("agree") === "1") {
    const { data, error } = await supabase.rpc("propose_budget_commitment", {
      p_household: me.householdId,
      p_category: b.category,
      p_amount_paise: b.amountPaise,
      p_note: null,
      p_expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    if (error) redirect(`${back(form)}error=${/already an open/.test(error.message) ? "open" : /no agreed/.test(error.message) ? "amount" : "failed"}`);
    redirect(`/household/decisions/${data as string}`);
  }
  const { error } = await supabase.rpc("set_budget", { p_household: me.householdId, p_category: b.category, p_amount_paise: b.amountPaise });
  redirect(`${back(form)}${error ? `error=${/proposal/.test(error.message) ? "agreed" : "failed"}` : "saved=1"}`);
}
