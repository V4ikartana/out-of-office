"use server";
import { redirect } from "next/navigation";
import { isMonth } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Mark or unmark a finished month as usual (D-070). Any resident; no proposal, nothing about money changes. */
export async function setUsualMonth(form: FormData): Promise<void> {
  const me = await requireMember();
  const month = String(form.get("month") ?? "");
  if (!isMonth(month)) redirect("/finance/summary");
  const on = form.get("on") === "1";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_usual_month", { p_household: me.householdId, p_month: `${month}-01`, p_on: on });
  redirect(`/finance/summary?month=${month}&${error ? "error=failed" : on ? "marked=1" : "unmarked=1"}`);
}
