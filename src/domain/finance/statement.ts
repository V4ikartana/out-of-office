/**
 * Monthly statement (FSD §5.4.3), computed from the append-only ledger. Pure and repeatable:
 * the same journals always give the same numbers. The statement month is the journal's `period`
 * (IST month it was booked into, A-03).
 *
 * Not yet built (truthful): issuing a month as a frozen snapshot with a hash, and the
 * open → statement_issued → settled period lifecycle. Until then every statement is a live view.
 */
import { assertBalanced, type JournalKind } from "./ledger";
import { MoneyError, type Paise } from "./money";
import { planSettlements, type Transfer } from "./settlement";

export interface StatementJournal {
  id: string;
  kind: string;
  /** First day of the IST month the journal is booked into: YYYY-MM-01. */
  period: string;
  createdAt: string;
  memo: string | null;
  entries: { userId: string; amountPaise: Paise }[];
}

export interface StatementExpense {
  id: string;
  category: string;
  expenseDate: string;
  totalPaise: Paise;
  status: "posted" | "reversed";
  shares: { userId: string; sharePaise: Paise }[];
}

export const JOURNAL_KIND_LABELS: Record<JournalKind, string> = {
  expense: "Shared expenses",
  reversal: "Reversals",
  cashback: "Cashback credited",
  cashback_adjustment: "Cashback after closing",
  cashback_reversal: "Cashback clawed back",
  settlement: "Confirmed payments",
  rent: "Rent paid to the landlord",
  adjustment: "Adjustments",
};

const KIND_ORDER = Object.keys(JOURNAL_KIND_LABELS) as JournalKind[];

export function journalKindLabel(kind: string): string {
  return JOURNAL_KIND_LABELS[kind as JournalKind] ?? "Other";
}

export interface KindTotal {
  kind: string;
  label: string;
  count: number;
  perMember: Map<string, Paise>;
}

export interface Statement {
  month: string;
  opening: Map<string, Paise>;
  movement: Map<string, Paise>;
  closing: Map<string, Paise>;
  byKind: KindTotal[];
  journals: StatementJournal[];
  /** Posted expenses dated in the month (reversed ones left out). */
  spending: {
    total: Paise;
    byCategory: { category: string; total: Paise }[];
    shareOf: Map<string, Paise>;
  };
  /** Suggested settle-up from the closing balances; empty when everyone is square. */
  plan: Transfer[];
}

function add(map: Map<string, Paise>, id: string, v: Paise) {
  map.set(id, (map.get(id) ?? 0) + v);
}

export function buildStatement(args: {
  month: string; // YYYY-MM
  journals: readonly StatementJournal[];
  expenses: readonly StatementExpense[];
  memberIds: readonly string[];
}): Statement {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(args.month))
    throw new MoneyError(`"${args.month}" is not a YYYY-MM month`);
  const periodStart = `${args.month}-01`;
  const zeroes = () =>
    new Map(args.memberIds.map((id) => [id, 0] as [string, Paise]));
  const opening = zeroes();
  const movement = zeroes();
  const kinds = new Map<string, KindTotal>();
  const inPeriod: StatementJournal[] = [];

  for (const j of args.journals) {
    assertBalanced({
      kind: j.kind as JournalKind,
      entries: j.entries.map((e) => ({
        memberId: e.userId,
        amount: e.amountPaise,
      })),
    });
    if (j.period < periodStart) {
      for (const e of j.entries) add(opening, e.userId, e.amountPaise);
    } else if (j.period === periodStart) {
      inPeriod.push(j);
      for (const e of j.entries) add(movement, e.userId, e.amountPaise);
      const k = kinds.get(j.kind) ?? {
        kind: j.kind,
        label: journalKindLabel(j.kind),
        count: 0,
        perMember: zeroes(),
      };
      k.count++;
      for (const e of j.entries) add(k.perMember, e.userId, e.amountPaise);
      kinds.set(j.kind, k);
    }
  }

  const closing = new Map(opening);
  for (const [id, v] of movement) add(closing, id, v);

  const posted = args.expenses.filter(
    (x) => x.status === "posted" && x.expenseDate.slice(0, 7) === args.month,
  );
  const byCategory = new Map<string, Paise>();
  const shareOf = zeroes();
  for (const x of posted) {
    add(byCategory, x.category, x.totalPaise);
    for (const s of x.shares) add(shareOf, s.userId, s.sharePaise);
  }

  let plan: Transfer[] = [];
  try {
    plan = planSettlements(closing);
  } catch {
    plan = []; // only when part of the ledger is hidden from this viewer; show no plan rather than a wrong one
  }

  const rank = (k: string) => {
    const i = KIND_ORDER.indexOf(k as JournalKind);
    return i < 0 ? KIND_ORDER.length : i;
  };
  return {
    month: args.month,
    opening,
    movement,
    closing,
    byKind: [...kinds.values()].sort((a, b) => rank(a.kind) - rank(b.kind)),
    journals: inPeriod.sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
    ),
    spending: {
      total: posted.reduce((s, x) => s + x.totalPaise, 0),
      byCategory: [...byCategory]
        .map(([category, total]) => ({ category, total }))
        .sort(
          (a, b) => b.total - a.total || a.category.localeCompare(b.category),
        ),
      shareOf,
    },
    plan,
  };
}

/** Plain-text summary for Copy text / sharing outside the app (FSD-GOV-01-AC3). */
export function statementText(
  st: Statement,
  opts: {
    monthLabel: string;
    nameOf: (id: string) => string;
    money: (p: Paise) => string;
    live: boolean;
  },
): string {
  const lines = [
    `OOO statement: ${opts.monthLabel}${opts.live ? " (in progress)" : ""}`,
    "",
  ];
  lines.push(`Shared spending: ${opts.money(st.spending.total)}`);
  for (const c of st.spending.byCategory)
    lines.push(`  ${c.category}: ${opts.money(c.total)}`);
  lines.push(
    "",
    "Balances at the end of the month (+ is owed to them, − owes):",
  );
  for (const [id, v] of [...st.closing].sort((a, b) =>
    opts.nameOf(a[0]).localeCompare(opts.nameOf(b[0])),
  )) {
    lines.push(`  ${opts.nameOf(id)}: ${v > 0 ? "+" : ""}${opts.money(v)}`);
  }
  lines.push("");
  if (st.plan.length === 0) lines.push("Everyone was square.");
  else {
    lines.push("Suggested settle-up:");
    for (const t of st.plan)
      lines.push(
        `  ${opts.nameOf(t.from)} pays ${opts.nameOf(t.to)} ${opts.money(t.amount)}`,
      );
  }
  return lines.join("\n");
}
