/**
 * Deposit ledger (FSD §6.2). Pure. Tracks what each resident has with the landlord, separately from
 * the shared ledger. Append-only: a mistake is undone by a reversing entry.
 */
import { isIsoDate } from "@/lib/dates";
import { formatPaise, parseRupees } from "./money";

export const DEPOSIT_KINDS = [
  { kind: "contribution", label: "Paid in" },
  { kind: "refund", label: "Refunded" },
  { kind: "deduction", label: "Deducted by the landlord" },
] as const;
export type DepositKind = (typeof DEPOSIT_KINDS)[number]["kind"];

export function buildDepositEntry(
  input: { memberId: string; kind: string; amount: string; date: string; note: string },
  ctx: { memberIds: string[]; today: string },
):
  | { ok: true; entry: { memberId: string; kind: DepositKind; amountPaise: number; date: string; note: string | null } }
  | { ok: false; field: "memberId" | "kind" | "amount" | "date" | "note"; message: string } {
  if (!ctx.memberIds.includes(input.memberId)) return { ok: false, field: "memberId", message: "Choose whose deposit this is." };
  const kind = DEPOSIT_KINDS.find((k) => k.kind === input.kind)?.kind;
  if (!kind) return { ok: false, field: "kind", message: "Choose paid in, refunded or deducted." };
  let amountPaise: number;
  try {
    amountPaise = parseRupees(input.amount);
  } catch {
    return { ok: false, field: "amount", message: "Enter the amount in rupees." };
  }
  if (amountPaise <= 0 || amountPaise > 100_000_000) return { ok: false, field: "amount", message: "Enter an amount above zero." };
  if (!isIsoDate(input.date) || input.date > ctx.today) return { ok: false, field: "date", message: "Enter a date up to today." };
  const note = input.note.trim();
  if (note.length > 280) return { ok: false, field: "note", message: "Keep the note under 280 characters." };
  return { ok: true, entry: { memberId: input.memberId, kind, amountPaise, date: input.date, note: note || null } };
}

export interface DepositRow {
  id: string;
  memberId: string;
  kind: DepositKind;
  amountPaise: number;
  reversesId: string | null;
}

/** Per person: paid in, refunded, deducted, and what the landlord still holds. Reversed pairs drop out. */
export function depositSummary(rows: DepositRow[]) {
  const reversed = new Set(rows.filter((r) => r.reversesId).map((r) => r.reversesId));
  const by = new Map<string, { memberId: string; contributedPaise: number; refundedPaise: number; deductedPaise: number; heldPaise: number }>();
  for (const r of rows) {
    if (r.reversesId || reversed.has(r.id)) continue;
    const s = by.get(r.memberId) ?? { memberId: r.memberId, contributedPaise: 0, refundedPaise: 0, deductedPaise: 0, heldPaise: 0 };
    if (r.kind === "contribution") s.contributedPaise += r.amountPaise;
    else if (r.kind === "refund") s.refundedPaise += r.amountPaise;
    else s.deductedPaise += r.amountPaise;
    s.heldPaise = s.contributedPaise - s.refundedPaise - s.deductedPaise;
    by.set(r.memberId, s);
  }
  return [...by.values()];
}

/**
 * How the deposit is settled when someone moves out (FSD §6.12). Each person's share of the landlord's
 * deductions is spelled out (never assumed equal), and what's left of the leaver's deposit comes back to them,
 * so they leave with nothing held. Everyone approves the plan before anything is recorded.
 */
export function buildExitDepositPlan(
  input: { deductions: Record<string, string>; refund: string; note: string },
  ctx: { leaverId: string; held: ReadonlyMap<string, number> },
):
  | { ok: true; plan: { lines: { memberId: string; deductionPaise: number }[]; refundPaise: number; note: string | null } }
  | { ok: false; field: "deductions" | "refund" | "note"; message: string } {
  const leaverHeld = ctx.held.get(ctx.leaverId) ?? 0;
  if (leaverHeld <= 0) return { ok: false, field: "refund", message: "They have no deposit with the landlord, so there's nothing to settle." };
  const lines: { memberId: string; deductionPaise: number }[] = [];
  for (const [memberId, raw] of Object.entries(input.deductions)) {
    if (raw.trim() === "") continue;
    let paise: number;
    try {
      paise = parseRupees(raw);
    } catch {
      return { ok: false, field: "deductions", message: "Enter each deduction in rupees." };
    }
    if (paise === 0) continue;
    const has = ctx.held.get(memberId) ?? 0;
    if (paise < 0 || paise > has) {
      return { ok: false, field: "deductions", message: "A deduction can't be more than what that person has in the deposit." };
    }
    lines.push({ memberId, deductionPaise: paise });
  }
  let refundPaise: number;
  try {
    refundPaise = parseRupees(input.refund || "0");
  } catch {
    return { ok: false, field: "refund", message: "Enter the refund in rupees." };
  }
  const leaverDeduction = lines.find((l) => l.memberId === ctx.leaverId)?.deductionPaise ?? 0;
  if (refundPaise < 0 || refundPaise + leaverDeduction !== leaverHeld) {
    return {
      ok: false,
      field: "refund",
      message: `The refund should be ${formatPaise(Math.max(0, leaverHeld - leaverDeduction))}: they have ${formatPaise(leaverHeld)} in, less their own deduction.`,
    };
  }
  const note = input.note.trim();
  if (note.length > 280) return { ok: false, field: "note", message: "Keep the reason under 280 characters." };
  if (lines.length > 0 && !note) return { ok: false, field: "note", message: "Say what the landlord deducted for." };
  return { ok: true, plan: { lines, refundPaise, note: note || null } };
}
