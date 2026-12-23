/**
 * BR-AI-04 multi-step requests (AI_TOOL_REGISTRY §10, D-077). One message can produce several drafts;
 * each keeps its own Confirm and Cancel. "Confirm all" is offered only when every card in the reply
 * touches no money and tells nobody, so one tap can never send a notice or move a balance.
 */
import type { DraftPreview } from "./tools";

/** Drafts that never touch money and never notify anyone, when their preview names nobody to notify. */
const QUIET_TOOLS = new Set([
  "draft_add_items",
  "draft_meal_choice",
  "draft_meal_plan",
  "draft_meal_preference",
  "draft_watchlist_item",
]);

export function canConfirmTogether(tool: string, payload: unknown, preview: DraftPreview): boolean {
  if (preview.notifies.length) return false;
  if (QUIET_TOOLS.has(tool)) return true;
  // Marking items bought is quiet; adding them as an expense is money.
  if (tool === "draft_purchase") return (payload as { expense?: unknown } | null)?.expense == null;
  return false;
}

/**
 * The ids "Confirm all" may cover: at least two cards still waiting, every waiting one quiet. Cards already
 * confirmed or cancelled don't count; one waiting card that notifies or touches money hides it.
 */
export function confirmAllIds(cards: readonly { id: string; status: string; quiet: boolean }[]): string[] {
  const waiting = cards.filter((c) => c.status === "pending");
  if (waiting.length < 2 || waiting.some((c) => !c.quiet)) return [];
  return waiting.map((c) => c.id);
}
