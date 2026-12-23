"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildDepositEntry } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

const s = (form: FormData, k: string, max = 100) => String(form.get(k) ?? "").slice(0, max);

export async function recordDeposit(form: FormData): Promise<void> {
  const me = await requireMember();
  const people = await householdResidents(me.householdId);
  const built = buildDepositEntry(
    { memberId: s(form, "memberId"), kind: s(form, "kind"), amount: s(form, "amount"), date: s(form, "date"), note: s(form, "note", 400) },
    { memberIds: people.map((p) => p.userId), today: istToday(new Date()) },
  );
  if (!built.ok) redirect(`/finance/deposits?error=${built.field}`);
  const e = (built as Extract<typeof built, { ok: true }>).entry;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("record_deposit_entry", {
    p_household: me.householdId,
    p_member: e.memberId,
    p_kind: e.kind,
    p_amount: e.amountPaise,
    p_date: e.date,
    p_note: e.note,
  });
  redirect(error ? "/finance/deposits?error=failed" : "/finance/deposits?saved=1");
}

const Reverse = z.object({ entryId: z.uuid(), reason: z.string().trim().min(1).max(280) });
export async function reverseDeposit(form: FormData): Promise<void> {
  await requireMember();
  const p = Reverse.safeParse({ entryId: form.get("entryId"), reason: form.get("reason") });
  if (!p.success) redirect("/finance/deposits?error=reason");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("reverse_deposit_entry", { p_entry: p.data.entryId, p_reason: p.data.reason });
  redirect(error ? "/finance/deposits?error=failed" : "/finance/deposits");
}
