/**
 * Journal construction (D-004). A journal is a set of per-member entries that sums to 0.
 * Sign convention: positive = the household owes this member; negative = member owes.
 * These builders are pure; the database persists them atomically and re-checks balance.
 */
import { MoneyError, assertPaise, assertPositivePaise, sumPaise, type Paise } from "./money";
import { computeNetShares, computeShares, type SplitSpec } from "./split";

export type JournalKind =
  | "expense"
  | "cashback"
  | "cashback_adjustment"
  | "cashback_reversal"
  | "settlement"
  | "rent"
  | "reversal"
  | "adjustment";

export interface Entry {
  memberId: string;
  amount: Paise;
}

export interface Journal {
  kind: JournalKind;
  entries: Entry[];
}

function collapse(map: Map<string, Paise>): Entry[] {
  return [...map]
    .filter(([, v]) => v !== 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([memberId, amount]) => ({ memberId, amount }));
}

function add(map: Map<string, Paise>, id: string, v: Paise) {
  map.set(id, (map.get(id) ?? 0) + v);
}

export function assertBalanced(j: Journal): void {
  for (const e of j.entries) assertPaise(e.amount, `entry for ${e.memberId}`);
  const sum = sumPaise(j.entries.map((e) => e.amount));
  if (sum !== 0) throw new MoneyError(`Journal ${j.kind} is unbalanced by ${sum} paise`);
}

export interface ExpenseInput {
  id: string; // used as rounding seed — stable per expense
  total: Paise;
  payers: { memberId: string; amount: Paise }[];
  split: SplitSpec;
}

export function expenseJournal(x: ExpenseInput): Journal {
  assertPositivePaise(x.total, "total");
  if (x.payers.length === 0) throw new MoneyError("Who paid? Add at least one payer");
  const paid = sumPaise(x.payers.map((p) => p.amount));
  if (x.payers.some((p) => p.amount <= 0)) throw new MoneyError("Payer amounts must be positive");
  if (paid !== x.total) throw new MoneyError(`Payers add up to ${paid} paise but the total is ${x.total} paise`);
  const net = new Map<string, Paise>();
  for (const p of x.payers) add(net, p.memberId, p.amount);
  for (const [id, share] of computeShares(x.total, x.split, x.id)) add(net, id, -share);
  const j: Journal = { kind: "expense", entries: collapse(net) };
  assertBalanced(j);
  return j;
}

/**
 * Confirmed (credited) cashback on an expense. The reward reduces the shared cost; the
 * cardholder keeps the cash, so their credit falls by the reward while each beneficiary's
 * debt falls by their share of it. Computed as the difference between net-share vectors so
 * that cumulative cashback always equals "split the net amount" exactly — including partial
 * and repeated credits.
 *
 * @param previouslyCredited cashback already booked on this expense (paise)
 * @param afterSettlement   true when the expense's period is already settled → booked as an
 *                          adjustment in the current period instead of rewriting history.
 */
export function cashbackJournal(args: {
  expense: ExpenseInput;
  recipientId: string;
  credited: Paise;
  previouslyCredited?: Paise;
  afterSettlement?: boolean;
}): Journal {
  const { expense, recipientId, credited } = args;
  const prev = args.previouslyCredited ?? 0;
  assertPaise(credited, "cashback");
  if (credited === 0) throw new MoneyError("Cashback amount must not be zero");
  assertPaise(prev, "previously credited");
  const cumulative = prev + credited;
  if (cumulative < 0) throw new MoneyError("Cannot reverse more cashback than was credited");
  if (cumulative > expense.total) throw new MoneyError("Cashback cannot exceed the expense amount");

  const before = computeNetShares(expense.total, expense.total - prev, expense.split, expense.id);
  const after = computeNetShares(expense.total, expense.total - cumulative, expense.split, expense.id);
  const net = new Map<string, Paise>();
  add(net, recipientId, -credited);
  for (const [id, b] of before) add(net, id, b - (after.get(id) ?? 0));

  const kind: JournalKind = credited < 0 ? "cashback_reversal" : args.afterSettlement ? "cashback_adjustment" : "cashback";
  const j: Journal = { kind, entries: collapse(net) };
  assertBalanced(j);
  return j;
}

/** Recorded payment from one member to another (manual UPI/cash/bank). */
export function settlementJournal(fromId: string, toId: string, amount: Paise): Journal {
  assertPositivePaise(amount, "settlement amount");
  if (fromId === toId) throw new MoneyError("You can't settle with yourself (we checked)");
  const j: Journal = {
    kind: "settlement",
    entries: collapse(new Map([[fromId, amount], [toId, -amount]])),
  };
  assertBalanced(j);
  return j;
}

/** Exact negation of a journal — the only way to "undo" a posted entry. */
export function reversalJournal(original: Journal): Journal {
  assertBalanced(original);
  const j: Journal = {
    kind: "reversal",
    entries: original.entries.map((e) => ({ memberId: e.memberId, amount: -e.amount })),
  };
  assertBalanced(j);
  return j;
}

export function balances(journals: readonly Journal[]): Map<string, Paise> {
  const out = new Map<string, Paise>();
  for (const j of journals) {
    assertBalanced(j);
    for (const e of j.entries) add(out, e.memberId, e.amount);
  }
  return out;
}
