/**
 * Moving out (BR-EXIT-01, FSD §6.12). Pure. Only the person leaving can start it (AC1). The move-out
 * date is agreed by everyone; settling is a shared checklist; access ends only once everything is square.
 */
import { formatPaise } from "@/domain/finance";
import { addDays, isIsoDate } from "@/lib/dates";
import { containsIdNumber } from "@/lib/sensitive";

export const EXIT_ITEMS = [
  { item: "final_bills", label: "Final bills split (pro-rated by days, or as agreed)" },
  { item: "deposit", label: "Deposit deductions agreed" },
  { item: "assets", label: "Shared things sorted out" },
  { item: "keys", label: "Keys and access cards returned" },
  { item: "utilities", label: "Utilities and accounts moved off their name" },
  { item: "replacement", label: "Room plan decided (new flatmate or not)" },
] as const;
export type ExitItem = (typeof EXIT_ITEMS)[number]["item"];

export type ExitStatus = "notice_given" | "agreed" | "withdrawn" | "settling" | "settled" | "closed";
export const EXIT_STATUS_LABELS: Record<ExitStatus, string> = {
  notice_given: "Notice given; date waiting for everyone's agreement",
  agreed: "Move-out date agreed",
  withdrawn: "Withdrawn",
  settling: "Settling up",
  settled: "Settled",
  closed: "Moved out",
};

export function buildNotice(
  input: { moveOut: string; notes: string },
  { today }: { today: string },
): { ok: true; notice: { moveOut: string; notes: string | null } } | { ok: false; field: "moveOut" | "notes"; message: string } {
  if (!isIsoDate(input.moveOut) || input.moveOut < today || input.moveOut > addDays(today, 180))
    return { ok: false, field: "moveOut", message: "Choose a move-out date from today up to 180 days ahead." };
  const notes = input.notes.trim();
  if (notes.length > 2000 || containsIdNumber(notes)) return { ok: false, field: "notes", message: "Keep notes under 2,000 characters, with no ID numbers." };
  return { ok: true, notice: { moveOut: input.moveOut, notes: notes || null } };
}

/** What still stands between the case and "settled". Same checks as the database. */
export function settlementBlockers(s: {
  balancePaise: number;
  itemsDone: readonly string[];
  assetsOwned: number;
  onRentPlan: boolean;
  depositHeldPaise?: number;
}): string[] {
  const out: string[] = [];
  if (s.balancePaise < 0) out.push(`Balance isn't settled yet: ${formatPaise(-s.balancePaise)} owed to the house`);
  if (s.balancePaise > 0) out.push(`Balance isn't settled yet: the house owes ${formatPaise(s.balancePaise)}`);
  const left = EXIT_ITEMS.filter((i) => !s.itemsDone.includes(i.item)).length;
  if (left) out.push(`Checklist: ${left} ${left === 1 ? "item" : "items"} left`);
  if (s.assetsOwned) out.push(`${s.assetsOwned} shared ${s.assetsOwned === 1 ? "item" : "items"} still part-owned; agree what happens to them on the assets page`);
  if (s.onRentPlan) out.push("The current rent plan still includes them; agree a new plan");
  if (s.depositHeldPaise && s.depositHeldPaise > 0) out.push(`Their deposit isn't settled: ${formatPaise(s.depositHeldPaise)} still with the landlord`);
  return out;
}

/** The leaver can close as soon as it's settled; the others only from the agreed move-out date. */
export function canClose(c: { status: ExitStatus; moveOut: string; today: string; isLeaver: boolean }): boolean {
  return c.status === "settled" && (c.isLeaver || c.today >= c.moveOut);
}
