import "server-only";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface BudgetRow {
  category: string;
  budgetPaise: number | null;
  committed: boolean;
  spentPaise: number;
}

/** Budget vs actual for a month (first day, YYYY-MM-01). Spending is net of credited cashback. */
export async function budgetVsActual(householdId: string, month: string): Promise<BudgetRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("budget_vs_actual", { p_household: householdId, p_month: month });
  if (error) throw new Error(`Could not load budgets: ${error.message}`);
  return ((data ?? []) as { category: string; budget_paise: number | string | null; committed: boolean; spent_paise: number | string }[]).map((r) => ({
    category: r.category,
    budgetPaise: r.budget_paise === null ? null : Number(r.budget_paise),
    committed: r.committed,
    spentPaise: Number(r.spent_paise),
  }));
}

export interface UsualRow {
  category: string;
  monthPaise: number;
  usualPaise: number | null;
}

/** This month by category against the average of the months residents marked as usual (D-070). */
export async function usualComparison(householdId: string, month: string): Promise<{ rows: UsualRow[]; usualMonths: string[] }> {
  const supabase = await createSupabaseServerClient();
  const [cmp, marked] = await Promise.all([
    supabase.rpc("usual_month_comparison", { p_household: householdId, p_month: month }),
    supabase.from("usual_months").select("month").eq("household_id", householdId).order("month", { ascending: false }),
  ]);
  if (cmp.error) throw new Error(`Could not compare months: ${cmp.error.message}`);
  if (marked.error) throw new Error(`Could not load usual months: ${marked.error.message}`);
  return {
    rows: ((cmp.data ?? []) as { category: string; month_paise: number | string; usual_paise: number | string | null }[]).map((r) => ({
      category: r.category,
      monthPaise: Number(r.month_paise),
      usualPaise: r.usual_paise === null ? null : Number(r.usual_paise),
    })),
    usualMonths: (marked.data ?? []).map((m) => (m.month as string).slice(0, 7)),
  };
}
