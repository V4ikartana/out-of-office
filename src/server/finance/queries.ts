import "server-only";
import { cache } from "react";
import {
  planSettlements,
  type CashbackExpense,
  type Paise,
  type SplitSpec,
  type Transfer,
} from "@/domain/finance";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * Finance reads. Every query runs as the signed-in resident, so RLS decides what comes back;
 * the household filter here is for correctness, not security.
 */

export interface Resident {
  userId: string;
  displayName: string;
  status: "active" | "departing" | "left";
}

/** Everyone who is or was in the household, active residents first, then by name. */
export const householdResidents = cache(
  async (householdId: string): Promise<Resident[]> => {
    const supabase = await createSupabaseServerClient();
    const { data: memberships, error } = await supabase
      .from("memberships")
      .select("user_id, status")
      .eq("household_id", householdId);
    if (error) throw new Error(`Could not load residents: ${error.message}`);
    const ids = (memberships ?? []).map((m) => m.user_id as string);
    const names = new Map<string, string>();
    if (ids.length) {
      const { data: profiles, error: pErr } = await supabase
        .from("profiles")
        .select("id, display_name")
        .in("id", ids);
      if (pErr) throw new Error(`Could not load names: ${pErr.message}`);
      for (const p of profiles ?? [])
        names.set(p.id as string, p.display_name as string);
    }
    const rank = (s: string) => (s === "left" ? 1 : 0);
    return (memberships ?? [])
      .map((m) => ({
        userId: m.user_id as string,
        displayName: names.get(m.user_id as string) ?? "Former resident",
        status: m.status as Resident["status"],
      }))
      .sort(
        (a, b) =>
          rank(a.status) - rank(b.status) ||
          a.displayName.localeCompare(b.displayName),
      );
  },
);

export function activeResidents(residents: Resident[]): Resident[] {
  return residents.filter((r) => r.status !== "left");
}

export interface BalanceSummary {
  /** Signed paise per resident: + the household owes them, − they owe the household. */
  balances: Map<string, Paise>;
  plan: Transfer[];
}

export const householdBalances = cache(
  async (householdId: string): Promise<BalanceSummary> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("member_balances")
      .select("user_id, balance_paise")
      .eq("household_id", householdId);
    if (error) throw new Error(`Could not load balances: ${error.message}`);
    const balances = new Map<string, Paise>();
    for (const row of data ?? [])
      balances.set(row.user_id as string, Number(row.balance_paise));
    let plan: Transfer[] = [];
    try {
      plan = planSettlements(balances);
    } catch {
      // Only possible when RLS hides part of the ledger (a former resident's view): show no plan rather than a wrong one.
      plan = [];
    }
    return { balances, plan };
  },
);

export interface ExpenseSummary {
  id: string;
  title: string;
  category: string;
  expenseDate: string;
  totalPaise: Paise;
  status: "posted" | "reversed";
  payers: { userId: string; amountPaise: Paise }[];
  shares: { userId: string; sharePaise: Paise }[];
}

interface ExpenseRow {
  id: string;
  title: string;
  category: string;
  expense_date: string;
  total_paise: number;
  status: "posted" | "reversed";
  expense_payers: { user_id: string; amount_paise: number }[];
  expense_splits: { user_id: string; share_paise: number }[];
}

const SUMMARY_COLUMNS =
  "id, title, category, expense_date, total_paise, status, expense_payers(user_id, amount_paise), expense_splits(user_id, share_paise)";

function toSummary(r: ExpenseRow): ExpenseSummary {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    expenseDate: r.expense_date,
    totalPaise: Number(r.total_paise),
    status: r.status,
    payers: r.expense_payers.map((p) => ({
      userId: p.user_id,
      amountPaise: Number(p.amount_paise),
    })),
    shares: r.expense_splits.map((s) => ({
      userId: s.user_id,
      sharePaise: Number(s.share_paise),
    })),
  };
}

export async function recentExpenses(
  householdId: string,
  limit = 50,
): Promise<ExpenseSummary[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("expenses")
    .select(SUMMARY_COLUMNS)
    .eq("household_id", householdId)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load expenses: ${error.message}`);
  return ((data ?? []) as unknown as ExpenseRow[]).map(toSummary);
}

export interface JournalLine {
  id: string;
  kind: string;
  memo: string | null;
  createdAt: string;
  entries: { userId: string; amountPaise: Paise }[];
}

export interface ExpenseDetail extends ExpenseSummary {
  splitMethod: string;
  splitSpec: SplitSpec;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  replacesId: string | null;
  replacedById: string | null;
  journals: JournalLine[];
}

export async function expenseDetail(
  householdId: string,
  id: string,
): Promise<ExpenseDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("expenses")
    .select(
      `${SUMMARY_COLUMNS}, split_method, split_spec, notes, created_by, created_at, journal_id, reversal_journal_id, replaces_expense_id, replaced_by_expense_id`,
    )
    .eq("household_id", householdId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load expense: ${error.message}`);
  if (!data) return null;
  const row = data as unknown as ExpenseRow & {
    split_method: string;
    split_spec: SplitSpec;
    notes: string | null;
    created_by: string;
    created_at: string;
    journal_id: string;
    reversal_journal_id: string | null;
    replaces_expense_id: string | null;
    replaced_by_expense_id: string | null;
  };
  const journalIds = [row.journal_id, row.reversal_journal_id].filter(
    (j): j is string => Boolean(j),
  );
  const { data: rewards, error: rErr } = await supabase
    .from("cashback_rewards")
    .select("id")
    .eq("expense_id", row.id);
  if (rErr) throw new Error(`Could not load cashback: ${rErr.message}`);
  const rewardIds = (rewards ?? []).map((r) => r.id as string);
  const cols =
    "id, kind, memo, created_at, ledger_entries(user_id, amount_paise)";
  const [own, cashback] = await Promise.all([
    supabase.from("ledger_journals").select(cols).in("id", journalIds),
    rewardIds.length
      ? supabase
          .from("ledger_journals")
          .select(cols)
          .eq("source_type", "cashback")
          .in("source_id", rewardIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const jErr = own.error ?? cashback.error;
  if (jErr) throw new Error(`Could not load ledger lines: ${jErr.message}`);
  const journals = [...(own.data ?? []), ...(cashback.data ?? [])].sort(
    (a, b) => (a.created_at as string).localeCompare(b.created_at as string),
  );
  return {
    ...toSummary(row),
    splitMethod: row.split_method,
    splitSpec: row.split_spec,
    notes: row.notes,
    replacesId: row.replaces_expense_id,
    replacedById: row.replaced_by_expense_id,
    createdBy: row.created_by,
    createdAt: row.created_at,
    journals: (
      (journals ?? []) as unknown as {
        id: string;
        kind: string;
        memo: string | null;
        created_at: string;
        ledger_entries: { user_id: string; amount_paise: number }[];
      }[]
    ).map((j) => ({
      id: j.id,
      kind: j.kind,
      memo: j.memo,
      createdAt: j.created_at,
      entries: j.ledger_entries.map((e) => ({
        userId: e.user_id,
        amountPaise: Number(e.amount_paise),
      })),
    })),
  };
}

export interface SettlementRow {
  id: string;
  fromUser: string;
  toUser: string;
  amountPaise: Paise;
  method: string;
  reference: string | null;
  status: "recorded" | "confirmed" | "disputed" | "cancelled";
  disputeReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export const householdSettlements = cache(
  async (householdId: string, limit = 100): Promise<SettlementRow[]> => {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("settlements")
      .select(
        "id, from_user, to_user, amount_paise, method, reference_note, status, dispute_reason, created_at, confirmed_at",
      )
      .eq("household_id", householdId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(`Could not load payments: ${error.message}`);
    return (data ?? []).map((s) => ({
      id: s.id as string,
      fromUser: s.from_user as string,
      toUser: s.to_user as string,
      amountPaise: Number(s.amount_paise),
      method: s.method as string,
      reference: (s.reference_note as string | null) ?? null,
      status: s.status as SettlementRow["status"],
      disputeReason: (s.dispute_reason as string | null) ?? null,
      createdAt: s.created_at as string,
      confirmedAt: (s.confirmed_at as string | null) ?? null,
    }));
  },
);

/** Payments recorded to me that I still need to confirm or have disputed. */
export function awaitingMyConfirmation(
  rows: SettlementRow[],
  meId: string,
): SettlementRow[] {
  return rows.filter(
    (s) =>
      s.toUser === meId && (s.status === "recorded" || s.status === "disputed"),
  );
}

// ── Paged reads (Supabase caps one response at 1,000 rows) ───────────────────

const PAGE = 1000;
/** Hard stop so a runaway household can't make one request load forever. */
const MAX_ROWS = 20_000;

async function pageAll<T>(
  label: string,
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{
    data: unknown[] | null;
    error: { message: string } | null;
  }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(`Could not load ${label}: ${error.message}`);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
  throw new Error(`Too many ${label} to load at once; narrow it to one month.`);
}

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return { from: `${month}-01`, to: next };
}

export interface ExpenseQuery {
  month?: string | null;
  category?: string | null;
  status?: "posted" | "reversed" | null;
}

/** Expenses with the database-side filters applied (member and text search are applied by the caller). */
export async function listExpenses(
  householdId: string,
  q: ExpenseQuery = {},
): Promise<ExpenseSummary[]> {
  const supabase = await createSupabaseServerClient();
  const rows = await pageAll<ExpenseRow>("expenses", (from, to) => {
    let query = supabase
      .from("expenses")
      .select(SUMMARY_COLUMNS)
      .eq("household_id", householdId);
    if (q.month) {
      const r = monthRange(q.month);
      query = query.gte("expense_date", r.from).lt("expense_date", r.to);
    }
    if (q.category) query = query.eq("category", q.category);
    if (q.status) query = query.eq("status", q.status);
    return query
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
  });
  return rows.map(toSummary);
}

export interface ExportExpenseRow extends ExpenseSummary {
  splitMethod: string;
  notes: string | null;
  createdAt: string;
}

export async function expensesForExport(
  householdId: string,
  month: string | null,
): Promise<ExportExpenseRow[]> {
  const supabase = await createSupabaseServerClient();
  const rows = await pageAll<
    ExpenseRow & {
      split_method: string;
      notes: string | null;
      created_at: string;
    }
  >("expenses", (from, to) => {
    let query = supabase
      .from("expenses")
      .select(`${SUMMARY_COLUMNS}, split_method, notes, created_at`)
      .eq("household_id", householdId);
    if (month) {
      const r = monthRange(month);
      query = query.gte("expense_date", r.from).lt("expense_date", r.to);
    }
    return query
      .order("expense_date")
      .order("created_at")
      .order("id")
      .range(from, to);
  });
  return rows.map((r) => ({
    ...toSummary(r),
    splitMethod: r.split_method,
    notes: r.notes,
    createdAt: r.created_at,
  }));
}

export interface LedgerJournal {
  id: string;
  kind: string;
  period: string;
  createdAt: string;
  memo: string | null;
  sourceType: string;
  sourceId: string | null;
  entries: { userId: string; amountPaise: Paise }[];
}

/** Journals with their entries, oldest first; `upTo` (YYYY-MM) keeps periods up to and including that month. */
export async function ledgerJournals(
  householdId: string,
  opts: { upTo?: string | null; only?: string | null } = {},
): Promise<LedgerJournal[]> {
  const supabase = await createSupabaseServerClient();
  const rows = await pageAll<{
    id: string;
    kind: string;
    period: string;
    created_at: string;
    memo: string | null;
    source_type: string;
    source_id: string | null;
    ledger_entries: { user_id: string; amount_paise: number }[];
  }>("ledger journals", (from, to) => {
    let query = supabase
      .from("ledger_journals")
      .select(
        "id, kind, period, created_at, memo, source_type, source_id, ledger_entries(user_id, amount_paise)",
      )
      .eq("household_id", householdId);
    if (opts.only) query = query.eq("period", `${opts.only}-01`);
    else if (opts.upTo) query = query.lte("period", `${opts.upTo}-01`);
    return query.order("created_at").order("id").range(from, to);
  });
  return rows.map((j) => ({
    id: j.id,
    kind: j.kind,
    period: j.period,
    createdAt: j.created_at,
    memo: j.memo,
    sourceType: j.source_type,
    sourceId: j.source_id,
    entries: j.ledger_entries.map((e) => ({
      userId: e.user_id,
      amountPaise: Number(e.amount_paise),
    })),
  }));
}

/** Months (YYYY-MM, newest first) that have at least one journal. */
export async function ledgerMonths(householdId: string): Promise<string[]> {
  const supabase = await createSupabaseServerClient();
  const rows = await pageAll<{ period: string }>("ledger months", (from, to) =>
    supabase
      .from("ledger_journals")
      .select("period")
      .eq("household_id", householdId)
      .order("period", { ascending: false })
      .range(from, to),
  );
  return [...new Set(rows.map((r) => r.period.slice(0, 7)))];
}

export async function settlementsForExport(
  householdId: string,
): Promise<SettlementRow[]> {
  const supabase = await createSupabaseServerClient();
  const rows = await pageAll<Record<string, unknown>>("payments", (from, to) =>
    supabase
      .from("settlements")
      .select(
        "id, from_user, to_user, amount_paise, method, reference_note, status, dispute_reason, created_at, confirmed_at",
      )
      .eq("household_id", householdId)
      .order("created_at")
      .order("id")
      .range(from, to),
  );
  return rows.map((s) => ({
    id: s.id as string,
    fromUser: s.from_user as string,
    toUser: s.to_user as string,
    amountPaise: Number(s.amount_paise),
    method: s.method as string,
    reference: (s.reference_note as string | null) ?? null,
    status: s.status as SettlementRow["status"],
    disputeReason: (s.dispute_reason as string | null) ?? null,
    createdAt: s.created_at as string,
    confirmedAt: (s.confirmed_at as string | null) ?? null,
  }));
}

// ── Cashback ─────────────────────────────────────────────────────────────────

export interface CashbackRow {
  id: string;
  expenseId: string;
  expenseTitle: string;
  expenseDate: string;
  expenseStatus: "posted" | "reversed";
  recipientId: string;
  program: string | null;
  rateBp: number | null;
  expectedPaise: Paise | null;
  creditedPaise: Paise;
  status:
    "expected" | "credited" | "partially_credited" | "reversed" | "rejected";
  confirmedAt: string | null;
  createdAt: string;
}

const CASHBACK_COLUMNS =
  "id, expense_id, recipient_id, program_label, expected_rate_bp, expected_paise, credited_paise, status, confirmed_at, created_at, expenses(title, expense_date, status)";

function toCashback(r: Record<string, unknown>): CashbackRow {
  const x = r.expenses as {
    title: string;
    expense_date: string;
    status: "posted" | "reversed";
  } | null;
  return {
    id: r.id as string,
    expenseId: r.expense_id as string,
    expenseTitle: x?.title ?? "Expense",
    expenseDate: x?.expense_date ?? "",
    expenseStatus: x?.status ?? "posted",
    recipientId: r.recipient_id as string,
    program: (r.program_label as string | null) ?? null,
    rateBp: r.expected_rate_bp == null ? null : Number(r.expected_rate_bp),
    expectedPaise: r.expected_paise == null ? null : Number(r.expected_paise),
    creditedPaise: Number(r.credited_paise),
    status: r.status as CashbackRow["status"],
    confirmedAt: (r.confirmed_at as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

export const householdCashback = cache(
  async (householdId: string): Promise<CashbackRow[]> => {
    const supabase = await createSupabaseServerClient();
    const rows = await pageAll<Record<string, unknown>>(
      "cashback",
      (from, to) =>
        supabase
          .from("cashback_rewards")
          .select(CASHBACK_COLUMNS)
          .eq("household_id", householdId)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
    );
    return rows.map(toCashback);
  },
);

export async function expenseCashback(
  householdId: string,
  expenseId: string,
): Promise<CashbackRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("cashback_rewards")
    .select(CASHBACK_COLUMNS)
    .eq("household_id", householdId)
    .eq("expense_id", expenseId)
    .order("created_at");
  if (error) throw new Error(`Could not load cashback: ${error.message}`);
  return (data ?? []).map((r) => toCashback(r as Record<string, unknown>));
}

/** Expected cashback not yet (fully) credited: shown as provisional, never on the ledger. */
export function provisionalCashback(rows: CashbackRow[]): Paise {
  return rows
    .filter(
      (r) =>
        r.expenseStatus === "posted" &&
        (r.status === "expected" || r.status === "partially_credited"),
    )
    .reduce(
      (s, r) => s + Math.max(0, (r.expectedPaise ?? 0) - r.creditedPaise),
      0,
    );
}

/** What the cashback forms need: the expense as the split engine sees it, and its rewards. */
export async function cashbackContext(
  householdId: string,
  expenseId: string,
): Promise<{ expense: CashbackExpense; rewards: CashbackRow[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(expenseId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("expenses")
    .select(
      "id, total_paise, status, split_spec, expense_payers(user_id, amount_paise)",
    )
    .eq("household_id", householdId)
    .eq("id", expenseId)
    .maybeSingle();
  if (error) throw new Error(`Could not load expense: ${error.message}`);
  if (!data) return null;
  const rewards = await expenseCashback(householdId, expenseId);
  const row = data as unknown as {
    id: string;
    total_paise: number;
    status: "posted" | "reversed";
    split_spec: SplitSpec;
    expense_payers: { user_id: string; amount_paise: number }[];
  };
  return {
    expense: {
      id: row.id,
      total: Number(row.total_paise),
      status: row.status,
      split: row.split_spec,
      payers: row.expense_payers.map((p) => ({
        memberId: p.user_id,
        amount: Number(p.amount_paise),
      })),
      creditedOnExpense: rewards.reduce((s, r) => s + r.creditedPaise, 0),
    },
    rewards,
  };
}

/** Residents' UPI IDs, for "Pay with UPI" (D-058). Only those who added one. */
export const householdUpiIds = cache(async (userIds: string[]): Promise<Record<string, string>> => {
  if (userIds.length === 0) return {};
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("profiles").select("id, upi_id").in("id", userIds);
  if (error) return {}; // a missing UPI ID only hides a shortcut
  return Object.fromEntries((data ?? []).filter((p) => p.upi_id).map((p) => [p.id as string, p.upi_id as string]));
});

/** Posted expenses near a date, with their payers, for the duplicate warning (FSD §5.2). */
export async function expensesNear(householdId: string, date: string, days = 2) {
  const supabase = await createSupabaseServerClient();
  const shift = (n: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const { data, error } = await supabase
    .from("expenses")
    .select("id, title, expense_date, total_paise, category, expense_payers(user_id)")
    .eq("household_id", householdId)
    .eq("status", "posted")
    .gte("expense_date", shift(-days))
    .lte("expense_date", shift(days))
    .limit(200);
  if (error) throw new Error(`Could not check for duplicates: ${error.message}`);
  return (data ?? []).map((e) => ({
    id: e.id as string,
    title: e.title as string,
    expenseDate: e.expense_date as string,
    totalPaise: Number(e.total_paise),
    category: e.category as string,
    payerIds: ((e.expense_payers as { user_id: string }[] | null) ?? []).map((p) => p.user_id),
  }));
}
