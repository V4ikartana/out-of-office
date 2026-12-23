/**
 * Shared grocery list (FSD §6.2, BR-CART-01). Pure: the list screen uses these for live hints and
 * the server actions re-run them; the database re-checks every transition and the expense link.
 * Quantities stay strings end to end (numeric(10,3) in the database), so no float maths happens here.
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";

export const GROCERY_UNITS = [
  { unit: "pcs", label: "pcs" },
  { unit: "kg", label: "kg" },
  { unit: "g", label: "g" },
  { unit: "l", label: "l" },
  { unit: "ml", label: "ml" },
  { unit: "pack", label: "pack" },
  { unit: "dozen", label: "dozen" },
  { unit: "bunch", label: "bunch" },
  { unit: "other", label: "other" },
] as const;
export type GroceryUnit = (typeof GROCERY_UNITS)[number]["unit"];

export const GROCERY_CATEGORIES = [
  { category: "produce", label: "Fruit and veg" },
  { category: "dairy", label: "Dairy" },
  { category: "staples", label: "Staples" },
  { category: "spices", label: "Spices" },
  { category: "snacks", label: "Snacks" },
  { category: "beverages", label: "Drinks" },
  { category: "cleaning", label: "Cleaning" },
  { category: "toiletries", label: "Toiletries" },
  { category: "other", label: "Other" },
] as const;
export type GroceryCategory = (typeof GROCERY_CATEGORIES)[number]["category"];

export function groceryCategoryLabel(category: string): string {
  return (
    GROCERY_CATEGORIES.find((c) => c.category === category)?.label ?? "Other"
  );
}

export type GroceryStatus = "needed" | "in_cart" | "bought" | "removed";

export const MAX_GROCERY_NAME = 80;
export const MAX_GROCERY_NOTE = 200;

/**
 * Duplicate-detection key: trimmed, lower-case, single spaces, simple singular ("tomatoes" →
 * "tomato", "eggs" → "egg"). The database computes the same key (migration 0008); a test keeps them equal.
 */
export function groceryKey(name: string): string {
  let k = name.trim().replace(/\s+/g, " ").toLowerCase();
  if (/(oes|ches|shes|xes|sses)$/.test(k)) k = k.slice(0, -2);
  else if (k.length > 3 && /[^s]s$/.test(k)) k = k.slice(0, -1);
  return k;
}

/** "1", "0.5", "2.250" → valid; up to 4 whole digits and 3 decimals, more than 0, at most 9,999. */
export function isQuantity(text: string): boolean {
  const t = text.trim();
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(t)) return false;
  return /[1-9]/.test(t);
}

/** Trailing zeros off for display: "2.500" → "2.5", "1.000" → "1". String work only. */
export function formatQuantity(q: string | number): string {
  const s = String(q);
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

export function quantityLabel(q: string | number, unit: string): string {
  const n = formatQuantity(q);
  return unit === "pcs" ? `${n}` : `${n} ${unit}`;
}

export interface GroceryInput {
  name: string;
  quantity: string;
  unit: string;
  category: string;
  note: string;
  private: boolean;
}
export type GroceryField =
  "name" | "quantity" | "unit" | "category" | "note" | "form";
export type GroceryResult =
  | {
      ok: true;
      item: {
        name: string;
        key: string;
        quantity: string;
        unit: GroceryUnit;
        category: GroceryCategory;
        note: string | null;
        private: boolean;
      };
    }
  | { ok: false; errors: { field: GroceryField; message: string }[] };

export function buildGroceryItem(input: GroceryInput): GroceryResult {
  const errors: { field: GroceryField; message: string }[] = [];
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) errors.push({ field: "name", message: "What do we need?" });
  else if (name.length > MAX_GROCERY_NAME)
    errors.push({
      field: "name",
      message: `Keep it under ${MAX_GROCERY_NAME} characters.`,
    });
  const quantity = input.quantity.trim() || "1";
  if (!isQuantity(quantity))
    errors.push({
      field: "quantity",
      message:
        "Quantity is a number more than 0 and up to 9,999 (three decimals at most).",
    });
  const unit = GROCERY_UNITS.find((u) => u.unit === input.unit)?.unit ?? null;
  if (!unit) errors.push({ field: "unit", message: "Choose a unit." });
  const category =
    GROCERY_CATEGORIES.find((c) => c.category === input.category)?.category ??
    null;
  if (!category)
    errors.push({ field: "category", message: "Choose a section." });
  const note = input.note.trim();
  if (note.length > MAX_GROCERY_NOTE)
    errors.push({
      field: "note",
      message: `Keep the note under ${MAX_GROCERY_NOTE} characters.`,
    });
  for (const [field, text] of [
    ["name", name],
    ["note", note],
  ] as const) {
    if (containsCardNumber(text))
      errors.push({ field, message: CARD_NUMBER_MESSAGE });
  }
  if (errors.length || !unit || !category) return { ok: false, errors };
  return {
    ok: true,
    item: {
      name,
      key: groceryKey(name),
      quantity,
      unit,
      category,
      note: note || null,
      private: input.private,
    },
  };
}

export interface ListedGrocery {
  id: string;
  name: string;
  quantity: string | number;
  unit: string;
  status: GroceryStatus;
  private: boolean;
}

/**
 * The item already on the list that this one duplicates: same key and unit, still needed or in the
 * cart, and on the same list (shared vs my private list) (FSD-CART-01-AC2).
 */
export function findDuplicate(
  item: { key: string; unit: string; private: boolean },
  list: readonly ListedGrocery[],
): ListedGrocery | null {
  return (
    list.find(
      (g) =>
        (g.status === "needed" || g.status === "in_cart") &&
        g.unit === item.unit &&
        g.private === item.private &&
        groceryKey(g.name) === item.key,
    ) ?? null
  );
}

/** Allowed moves (FSD §6.2 state machine). `linked` = the item is on a posted expense. */
export function canMoveGrocery(
  from: GroceryStatus,
  to: GroceryStatus,
  opts: { linked: boolean; removedDaysAgo?: number },
): boolean {
  if (from === "needed")
    return to === "in_cart" || to === "bought" || to === "removed";
  if (from === "in_cart")
    return to === "needed" || to === "bought" || to === "removed";
  if (from === "bought") return to === "in_cart" && !opts.linked;
  if (from === "removed")
    return to === "needed" && (opts.removedDaysAgo ?? 0) <= 7;
  return false;
}

export interface BoughtGrocery {
  id: string;
  name: string;
  quantity: string | number;
  unit: string;
  purchaserId: string | null;
  linked: boolean;
  private: boolean;
}

/**
 * Prefill for "Create expense from bought items": groceries, paid by the purchaser when everyone
 * selected was bought by the same person (else by me), an item split with each item's label and a
 * blank amount, shared by everyone until edited.
 */
export function groceryExpensePreset(
  items: readonly BoughtGrocery[],
  ctx: { meId: string; memberIds: readonly string[] },
) {
  const usable = items.filter((i) => !i.linked && !i.private);
  const purchasers = [...new Set(usable.map((i) => i.purchaserId))];
  const payerId =
    purchasers.length === 1 &&
    purchasers[0] &&
    ctx.memberIds.includes(purchasers[0])
      ? purchasers[0]
      : ctx.meId;
  return {
    itemIds: usable.map((i) => i.id),
    title: usable.length === 1 ? usable[0].name : "Groceries",
    category: "groceries" as const,
    payerId,
    items: usable.map((i) => ({
      label: `${i.name} (${quantityLabel(i.quantity, i.unit)})`.slice(0, 120),
      amount: "",
      participants: [...ctx.memberIds],
    })),
  };
}
