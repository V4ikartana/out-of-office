"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { expenseRpcPayload, MoneyError, parseRupees, type ExpenseDraft } from "@/domain/finance";
import { buildIssue, type IssueStatus } from "@/domain/repairs";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { repairIssue } from "@/server/household/repairs";
import { createSupabaseServerClient } from "@/server/supabase/server";

const id = z.uuid();
const back = (issueId: string, query: string): never => redirect(`/household/issues/${issueId}?${query}`);

/** Report a repair. Urgent and high reports notify the others (FSD-CARE-01-AC1). */
export async function reportIssue(form: FormData): Promise<void> {
  const me = await requireMember();
  const r = buildIssue({
    title: String(form.get("title") ?? "").slice(0, 200),
    category: String(form.get("category") ?? ""),
    severity: String(form.get("severity") ?? ""),
    details: String(form.get("details") ?? "").slice(0, 2000),
  });
  if (!r.ok) redirect(`/household/issues/new?error=${r.field}`);
  const issue = (r as Extract<typeof r, { ok: true }>).issue;
  const contact = id.safeParse(form.get("contactId"));
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("report_issue", {
    p_household: me.householdId,
    p_title: issue.title,
    p_category: issue.category,
    p_severity: issue.severity,
    p_details: issue.details,
    p_contact: contact.success ? contact.data : null,
  });
  if (error) redirect("/household/issues/new?error=failed");
  redirect(`/household/issues/${data as string}?reported=1`);
}

export async function volunteer(form: FormData): Promise<void> {
  await requireMember();
  const i = id.safeParse(form.get("issueId"));
  if (!i.success) redirect("/household/issues");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("volunteer_for_issue", { p_id: i.data, p_on: form.get("on") === "1" });
  back(i.data, error ? (/already/.test(error.message) ? "error=taken" : "error=failed") : "saved=1");
}

const Status = z.enum(["open", "in_progress", "resolved", "wont_fix"]);

export async function setIssueStatus(form: FormData): Promise<void> {
  await requireMember();
  const i = id.safeParse(form.get("issueId"));
  if (!i.success) redirect("/household/issues");
  const s = Status.safeParse(form.get("status"));
  const note = String(form.get("note") ?? "").trim().slice(0, 1000);
  if (!s.success) back(i.data, "error=failed");
  const status = s.data as IssueStatus;
  if ((status === "resolved" || status === "wont_fix") && !note) back(i.data, `error=${status === "resolved" ? "resolution" : "reason"}`);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_issue_status", { p_id: i.data, p_status: status, p_note: note || null });
  back(i.data, error ? (/move/.test(error.message) ? "error=step" : /check/.test(error.message) ? "error=sensitive" : "error=failed") : "saved=1");
}

/** FSD-CARE-01-AC3: the repair cost becomes one shared expense, split equally, paid by you. */
export async function payRepair(form: FormData): Promise<void> {
  const me = await requireMember();
  const i = id.safeParse(form.get("issueId"));
  const x = id.safeParse(form.get("expenseId"));
  if (!i.success || !x.success) redirect("/household/issues");
  let total: number;
  try {
    total = parseRupees(String(form.get("amount") ?? ""));
  } catch (e) {
    if (e instanceof MoneyError) back(i.data, "error=amount");
    throw e;
  }
  if (total! <= 0 || total! > 1_00_00_000_00) back(i.data, "error=amount");
  const [issue, residents] = await Promise.all([repairIssue(me.householdId, i.data), householdResidents(me.householdId)]);
  if (!issue) redirect("/household/issues");
  const draft: ExpenseDraft = {
    id: x.data,
    title: `Repair: ${issue.title}`.slice(0, 120),
    category: "maintenance",
    expenseDate: istToday(new Date()),
    total: total!,
    payers: [{ memberId: me.userId, amount: total! }],
    split: { method: "equal", participants: activeResidents(residents).map((r) => r.userId) },
  };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("pay_repair", {
    p_household: me.householdId,
    p_issue: issue.id,
    p_payload: expenseRpcPayload(draft),
    p_idempotency_key: `repair:${x.data}`,
  });
  back(i.data, error ? (/already/.test(error.message) ? "error=paid" : "error=failed") : "paid=1");
}
