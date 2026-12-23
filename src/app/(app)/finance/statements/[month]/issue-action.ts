"use server";
import { redirect } from "next/navigation";
import { isMonth, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { monthStatement } from "@/server/finance/statements";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Freeze a finished month (D-061). The server works the statement out; the browser sends only the month. */
export async function issueStatement(form: FormData): Promise<void> {
  const me = await requireMember();
  const month = String(form.get("month") ?? "");
  if (!isMonth(month) || month >= istToday(new Date()).slice(0, 7)) redirect("/finance/statements");
  const { snapshot, hash } = await monthStatement(me.householdId, month);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("issue_statement", {
    p_household: me.householdId,
    p_period: `${month}-01`,
    p_body: snapshot,
    p_hash: hash,
  });
  redirect(`/finance/statements/${month}?${error ? "issue=failed" : "issued=1"}`);
}
