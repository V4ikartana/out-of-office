"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { EXIT_ITEMS, buildNotice } from "@/domain/exit";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { exitCases } from "@/server/household/exit";
import { buildExitDepositPlan, depositSummary } from "@/domain/finance";
import { depositEntries } from "@/server/finance/bills";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";

const id = z.uuid();
const week = () => new Date(Date.now() + 7 * 86_400_000).toISOString();
const reason = (m: string) =>
  /balance/.test(m) ? "balance" : /checklist/.test(m) ? "items" : /part-own/.test(m) ? "assets" : /rent plan/.test(m) ? "rent"
    : /already moving|already a/.test(m) ? "live" : /waiting/.test(m) ? "waiting" : /move-out date/.test(m) ? "early" : "failed";

export async function giveNotice(form: FormData): Promise<void> {
  const me = await requireMember();
  const built = buildNotice(
    { moveOut: String(form.get("moveOut") ?? "").slice(0, 10), notes: String(form.get("notes") ?? "").slice(0, 2100) },
    { today: istToday(new Date()) },
  );
  if (!built.ok) redirect(`/profile/offboarding?error=${built.field}`);
  const n = (built as Extract<typeof built, { ok: true }>).notice;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("start_exit", {
    p_household: me.householdId,
    p_move_out: n.moveOut,
    p_notes: n.notes,
    p_expires_at: week(),
  });
  if (error) redirect(`/profile/offboarding?error=${reason(error.message)}`);
  redirect(`/household/exit/${data as string}?notice=1`);
}

export async function proposeNewDate(form: FormData): Promise<void> {
  await requireMember();
  const c = id.safeParse(form.get("caseId"));
  if (!c.success) redirect("/profile/offboarding");
  const built = buildNotice({ moveOut: String(form.get("moveOut") ?? "").slice(0, 10), notes: "" }, { today: istToday(new Date()) });
  if (!built.ok) redirect(`/household/exit/${c.data}?error=moveOut`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("propose_exit_date", {
    p_case: c.data,
    p_move_out: (built as Extract<typeof built, { ok: true }>).notice.moveOut,
    p_expires_at: week(),
  });
  redirect(`/household/exit/${c.data}?${error ? `error=${reason(error.message)}` : "proposed=1"}`);
}

/** One action for the shared steps; the database checks who may do what. */
export async function exitStep(form: FormData): Promise<void> {
  const me = await requireMember();
  const c = id.safeParse(form.get("caseId"));
  if (!c.success) redirect("/household");
  const step = String(form.get("step") ?? "");
  const supabase = await createSupabaseServerClient();
  if (step === "close") {
    const { data: paths, error } = await supabase.rpc("close_exit", { p_case: c.data });
    if (error) redirect(`/household/exit/${c.data}?error=${reason(error.message)}`);
    // The leaver's private vault files: the database already checked this close is allowed and deleted their
    // records. Remaining residents can't touch those files through storage policies, so this one cleanup uses
    // the privileged client, limited to the paths the database returned.
    const list = (paths as string[] | null) ?? [];
    if (list.length) await createSupabaseAdminClient().storage.from("vault").remove(list);
    const leaver = (await exitCases(me.householdId)).find((x) => x.id === c.data)?.leavingMember;
    redirect(leaver === me.userId || !leaver ? "/" : `/household/exit/${c.data}?closed=1`);
  }
  const call =
    step === "withdraw" ? supabase.rpc("withdraw_exit", { p_case: c.data })
    : step === "settling" ? supabase.rpc("start_exit_settling", { p_case: c.data })
    : step === "settle" ? supabase.rpc("settle_exit", { p_case: c.data })
    : null;
  if (!call) redirect(`/household/exit/${c.data}`);
  const { error } = await call;
  redirect(`/household/exit/${c.data}?${error ? `error=${reason(error.message)}` : `${step}=1`}`);
}

export async function tickItem(form: FormData): Promise<void> {
  await requireMember();
  const c = id.safeParse(form.get("caseId"));
  const item = z.enum(EXIT_ITEMS.map((i) => i.item) as [string, ...string[]]).safeParse(form.get("item"));
  if (!c.success || !item.success) redirect("/household");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_exit_item", {
    p_case: c.data,
    p_item: item.data,
    p_done: form.get("done") === "1",
    p_note: String(form.get("note") ?? "").slice(0, 280) || null,
  });
  redirect(`/household/exit/${c.data}${error ? "?error=failed" : ""}#checklist`);
}

/** Proposes how the deposit is settled (D-044). Everyone living here approves it before anything is recorded. */
export async function proposeExitDeposit(form: FormData): Promise<void> {
  const me = await requireMember();
  const c = id.safeParse(form.get("caseId"));
  if (!c.success) redirect("/household");
  const back = `/household/exit/${c.data}`;
  const exit = (await exitCases(me.householdId)).find((x) => x.id === c.data);
  if (!exit) redirect("/household");
  const residents = activeResidents(await householdResidents(me.householdId));
  const held = new Map(depositSummary(await depositEntries(me.householdId)).map((s) => [s.memberId, s.heldPaise]));
  const deductions: Record<string, string> = {};
  for (const r of residents) deductions[r.userId] = String(form.get(`deduction:${r.userId}`) ?? "").slice(0, 15);
  const built = buildExitDepositPlan(
    { deductions, refund: String(form.get("refund") ?? "").slice(0, 15), note: String(form.get("note") ?? "").slice(0, 400) },
    { leaverId: exit!.leavingMember, held },
  );
  if (!built.ok) redirect(`${back}?error=deposit_${built.field}#deposit`);
  const plan = (built as Extract<typeof built, { ok: true }>).plan;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("propose_exit_deposit", {
    p_case: c.data,
    p_lines: plan.lines.map((l) => ({ member: l.memberId, deduction_paise: l.deductionPaise })),
    p_refund: plan.refundPaise,
    p_note: plan.note,
    p_expires_at: week(),
  });
  if (error) redirect(`${back}?error=${/already waiting/.test(error.message) ? "deposit_waiting" : /ID numbers/.test(error.message) ? "deposit_note" : "failed"}#deposit`);
  redirect(`${back}?deposit=proposed#deposit`);
}
