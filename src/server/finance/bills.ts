import "server-only";
import type { BillInstanceStatus, Cadence, DepositKind } from "@/domain/finance";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Recurring bills, deposits and the digest (FSD §6.2). Reads run as the resident, so RLS decides. */

export async function refreshBills(householdId: string): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("refresh_bills", { p_household: householdId });
  if (error) throw new Error(`Could not refresh bills: ${error.message}`);
}

export interface BillTemplate {
  id: string;
  name: string;
  category: string;
  expectedPaise: number | null;
  cadence: Cadence;
  dueDay: number;
  startMonth: string;
  payerId: string | null;
  participants: string[];
  reminderDays: number;
  status: "proposed" | "active" | "paused" | "ended";
  proposalId: string | null;
}
export interface BillInstance {
  id: string;
  templateId: string;
  dueDate: string;
  status: BillInstanceStatus;
  expenseId: string | null;
  skipReason: string | null;
}

export async function householdBills(householdId: string): Promise<{ templates: BillTemplate[]; instances: BillInstance[] }> {
  const supabase = await createSupabaseServerClient();
  const [t, i] = await Promise.all([
    supabase
      .from("bill_templates")
      .select("id, name, category, expected_paise, cadence, due_day, start_month, payer_id, participants, reminder_days, status, proposal_id")
      .eq("household_id", householdId)
      .order("name"),
    supabase
      .from("bill_instances")
      .select("id, template_id, due_date, status, expense_id, skip_reason")
      .eq("household_id", householdId)
      .order("due_date", { ascending: false })
      .limit(200),
  ]);
  if (t.error || i.error) throw new Error(`Could not load bills: ${(t.error ?? i.error)!.message}`);
  return {
    templates: (t.data ?? []).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      category: r.category as string,
      expectedPaise: r.expected_paise === null ? null : Number(r.expected_paise),
      cadence: r.cadence as Cadence,
      dueDay: r.due_day as number,
      startMonth: r.start_month as string,
      payerId: (r.payer_id as string | null) ?? null,
      participants: r.participants as string[],
      reminderDays: r.reminder_days as number,
      status: r.status as BillTemplate["status"],
      proposalId: (r.proposal_id as string | null) ?? null,
    })),
    instances: (i.data ?? []).map((r) => ({
      id: r.id as string,
      templateId: r.template_id as string,
      dueDate: r.due_date as string,
      status: r.status as BillInstanceStatus,
      expenseId: (r.expense_id as string | null) ?? null,
      skipReason: (r.skip_reason as string | null) ?? null,
    })),
  };
}

/** An open bill instance and its template, for "Pay". */
export async function billForPayment(householdId: string, instanceId: string) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("bill_instances")
    .select("id, status, bill_templates(name, category, expected_paise, payer_id, participants)")
    .eq("household_id", householdId)
    .eq("id", instanceId)
    .maybeSingle();
  const t = data?.bill_templates as unknown as { name: string; category: string; expected_paise: number | null; payer_id: string | null; participants: string[] } | null;
  if (!data || data.status !== "open" || !t) return null;
  return {
    instanceId: data.id as string,
    name: t.name,
    category: t.category,
    expectedPaise: t.expected_paise === null ? null : Number(t.expected_paise),
    payerId: t.payer_id,
    participants: t.participants,
  };
}

export interface DepositEntry {
  id: string;
  memberId: string;
  kind: DepositKind;
  amountPaise: number;
  date: string;
  note: string | null;
  reversesId: string | null;
}

export async function depositEntries(householdId: string): Promise<DepositEntry[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("deposit_entries")
    .select("id, member_id, kind, amount_paise, entry_date, note, reverses_id")
    .eq("household_id", householdId)
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(`Could not load deposits: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    memberId: r.member_id as string,
    kind: r.kind as DepositKind,
    amountPaise: Number(r.amount_paise),
    date: r.entry_date as string,
    note: (r.note as string | null) ?? null,
    reversesId: (r.reverses_id as string | null) ?? null,
  }));
}

export interface Digest {
  month: string;
  spentPaise: number;
  expenseCount: number;
  byCategory: { category: string; paise: number }[];
  cashbackPaise: number;
  budgetsOver: number;
  budgetsNear: number;
  billsPaid: number;
  billsOpen: number;
  openProposals: number;
  paymentsToConfirm: number;
}

export async function monthlyDigest(householdId: string, month: string): Promise<Digest> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("monthly_digest", { p_household: householdId, p_month: month });
  if (error) throw new Error(`Could not load the digest: ${error.message}`);
  const d = data as Record<string, unknown>;
  const n = (k: string) => Number(d[k] ?? 0);
  return {
    month: String(d.month),
    spentPaise: n("spent_paise"),
    expenseCount: n("expense_count"),
    byCategory: ((d.by_category as { category: string; paise: number }[]) ?? []).map((c) => ({ category: c.category, paise: Number(c.paise) })),
    cashbackPaise: n("cashback_paise"),
    budgetsOver: n("budgets_over"),
    budgetsNear: n("budgets_near"),
    billsPaid: n("bills_paid"),
    billsOpen: n("bills_open"),
    openProposals: n("open_proposals"),
    paymentsToConfirm: n("payments_to_confirm"),
  };
}
