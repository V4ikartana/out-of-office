import "server-only";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface MyMonth {
  sharePaise: number;
  byCategory: { category: string; paise: number }[];
  paidPaise: number;
  cashbackPaise: number;
  settledOutPaise: number;
  settledInPaise: number;
}

/** The signed-in resident's own figures for a month. The database returns nothing about anyone else. */
export async function myMonthSummary(householdId: string, month: string): Promise<MyMonth> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("my_month_summary", { p_household: householdId, p_month: month });
  if (error) throw new Error(`Could not load your month: ${error.message}`);
  const d = data as Record<string, unknown>;
  return {
    sharePaise: Number(d.share_paise),
    byCategory: ((d.by_category as { category: string; paise: number | string }[]) ?? []).map((c) => ({ category: c.category, paise: Number(c.paise) })),
    paidPaise: Number(d.paid_paise),
    cashbackPaise: Number(d.cashback_paise),
    settledOutPaise: Number(d.settled_out_paise),
    settledInPaise: Number(d.settled_in_paise),
  };
}
