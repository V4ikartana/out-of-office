"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildBillTemplate } from "@/domain/finance";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

const s = (form: FormData, k: string) => String(form.get(k) ?? "").slice(0, 100);

export async function saveBill(form: FormData): Promise<void> {
  const me = await requireMember();
  const residents = activeResidents(await householdResidents(me.householdId));
  const template = s(form, "templateId");
  if (template && !z.uuid().safeParse(template).success) redirect("/finance/bills?error=failed");
  const built = buildBillTemplate(
    {
      name: s(form, "name"),
      category: s(form, "category"),
      expected: s(form, "expected"),
      cadence: s(form, "cadence"),
      dueDay: s(form, "dueDay"),
      // An edit keeps the original start month; the database never moves it earlier.
      startMonth: s(form, "startMonth") || istToday(new Date()).slice(0, 7),
      payerId: s(form, "payerId"),
      participants: form.getAll("participants").map(String).slice(0, 20),
      reminderDays: s(form, "reminderDays"),
    },
    { memberIds: residents.map((r) => r.userId), currentMonth: template ? "0000-01" : istToday(new Date()).slice(0, 7) },
  );
  if (!built.ok) redirect(`/finance/bills?error=${built.field}`);
  const t = (built as Extract<typeof built, { ok: true }>).template;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_bill_template", {
    p_household: me.householdId,
    p_template: template || null,
    p_name: t.name,
    p_category: t.category,
    p_expected: t.expectedPaise,
    p_cadence: t.cadence,
    p_due_day: t.dueDay,
    p_start_month: t.startMonth,
    p_payer: t.payerId,
    p_participants: t.participants,
    p_reminder_days: t.reminderDays,
    p_expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  });
  if (error) redirect(`/finance/bills?error=${/open proposal/.test(error.message) ? "open" : "failed"}`);
  const proposal = (data as { proposal_id: string | null }).proposal_id;
  redirect(proposal ? `/household/decisions/${proposal}` : "/finance/bills?saved=1");
}

const Status = z.object({ templateId: z.uuid(), status: z.enum(["active", "paused", "ended"]) });
export async function setBillStatus(form: FormData): Promise<void> {
  await requireMember();
  const p = Status.safeParse({ templateId: form.get("templateId"), status: form.get("status") });
  if (!p.success) redirect("/finance/bills?error=failed");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_bill_template_status", { p_template: p.data.templateId, p_status: p.data.status });
  redirect(error ? "/finance/bills?error=failed" : "/finance/bills");
}

const Skip = z.object({ instanceId: z.uuid(), reason: z.string().trim().min(1).max(280) });
export async function skipBill(form: FormData): Promise<void> {
  await requireMember();
  const p = Skip.safeParse({ instanceId: form.get("instanceId"), reason: form.get("reason") });
  if (!p.success) redirect("/finance/bills?error=reason");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("skip_bill", { p_instance: p.data.instanceId, p_reason: p.data.reason });
  redirect(error ? "/finance/bills?error=failed" : "/finance/bills");
}
