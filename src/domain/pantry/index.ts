/**
 * Pantry (FSD §6.3, BR-CART-02). Pure. Optional, lightweight stock: status is derived from quantity
 * against an optional low threshold. Running low only ever suggests a grocery item (FSD-CART-02-AC1).
 * Quantities stay strings (numeric(10,3) in the database); comparisons are done on scaled integers.
 */
import { GROCERY_UNITS, groceryKey, type GroceryUnit } from "@/domain/groceries";
import { addDays, isIsoDate } from "@/lib/dates";

export const PANTRY_LOCATIONS = [
  { location: "kitchen", label: "Kitchen" },
  { location: "fridge", label: "Fridge" },
  { location: "freezer", label: "Freezer" },
  { location: "store", label: "Store room" },
  { location: "other", label: "Other" },
] as const;
export type PantryLocation = (typeof PANTRY_LOCATIONS)[number]["location"];
export type PantryStatus = "in_stock" | "low" | "out" | "archived";

export const PANTRY_STATUS_LABELS: Record<PantryStatus, string> = {
  in_stock: "In stock",
  low: "Running low",
  out: "Out",
  archived: "Archived",
};

const QTY = /^\d{1,4}(\.\d{1,3})?$/;
/** "2.5" → 2500 (thousandths), integer maths only. */
function milli(q: string): number {
  const [w, f = ""] = q.split(".");
  return Number(w) * 1000 + Number(f.padEnd(3, "0"));
}

export interface PantryInput {
  name: string;
  quantity: string;
  unit: string;
  lowThreshold: string;
  expiryDate: string;
  location: string;
}
export type PantryField = keyof PantryInput;

export function buildPantryItem(
  input: PantryInput,
  today: string,
):
  | { ok: true; item: { name: string; key: string; quantity: string; unit: GroceryUnit; lowThreshold: string | null; expiryDate: string | null; location: PantryLocation } }
  | { ok: false; field: PantryField; message: string } {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name || name.length > 80) return { ok: false, field: "name", message: "Give it a name, up to 80 characters." };
  const quantity = input.quantity.trim() || "0";
  if (!QTY.test(quantity)) return { ok: false, field: "quantity", message: "Enter how much is left, 0 or more (up to 9999)." };
  if (!GROCERY_UNITS.some((u) => u.unit === input.unit)) return { ok: false, field: "unit", message: "Choose a unit." };
  const low = input.lowThreshold.trim();
  if (low && !QTY.test(low)) return { ok: false, field: "lowThreshold", message: "Enter a number for 'running low at', or leave it blank." };
  const expiry = input.expiryDate.trim();
  if (expiry && (!isIsoDate(expiry) || expiry < today || expiry > addDays(today, 3650)))
    return { ok: false, field: "expiryDate", message: "Enter an expiry date from today onwards." };
  if (!PANTRY_LOCATIONS.some((l) => l.location === input.location)) return { ok: false, field: "location", message: "Choose where it's kept." };
  return {
    ok: true,
    item: {
      name,
      key: groceryKey(name),
      quantity,
      unit: input.unit as GroceryUnit,
      lowThreshold: low || null,
      expiryDate: expiry || null,
      location: input.location as PantryLocation,
    },
  };
}

/** Same rule as public.pantry_status() in migration 0022. */
export function pantryStatus(i: { quantity: string; lowThreshold: string | null; archived: boolean }): PantryStatus {
  if (i.archived) return "archived";
  const q = milli(String(i.quantity));
  if (q === 0) return "out";
  if (i.lowThreshold !== null && q <= milli(String(i.lowThreshold))) return "low";
  return "in_stock";
}

/** Expiring within two days (FSD §6.3), or already past. */
export function expiringSoon(expiryDate: string | null, today: string): boolean {
  return expiryDate !== null && expiryDate <= addDays(today, 2);
}

/**
 * What the Intern may say about stock (AI_TOOL_REGISTRY P8: never infer pantry stock). Only recorded items,
 * archived ones left out; out, low and use-soon first. Untracked or empty means `pantry: null` and a plain
 * "I don't know what's in stock".
 */
export function pantryForIntern(
  rows: readonly { name: string; quantity: string; unit: string; lowThreshold: string | null; expiryDate: string | null; location: string; archived: boolean }[],
  today: string,
  tracked: boolean,
): {
  summary: string;
  pantry: { name: string; quantity: string; unit: string; status: PantryStatus; expiresSoon: boolean; location: string }[] | null;
} {
  const live = rows.filter((r) => !r.archived).slice(0, 80);
  if (!tracked || live.length === 0) {
    return { summary: "The pantry isn't tracked here, so I don't know what's in stock. Check the kitchen.", pantry: null };
  }
  const rank: Record<PantryStatus, number> = { out: 0, low: 1, in_stock: 2, archived: 3 };
  const items = live
    .map((r) => ({
      name: r.name,
      quantity: String(Number(r.quantity)),
      unit: r.unit,
      status: pantryStatus(r),
      expiresSoon: expiringSoon(r.expiryDate, today),
      location: r.location,
    }))
    .sort((a, b) => rank[a.status] - rank[b.status] || Number(b.expiresSoon) - Number(a.expiresSoon) || a.name.localeCompare(b.name));
  const out = items.filter((i) => i.status === "out").map((i) => i.name);
  const low = items.filter((i) => i.status === "low").map((i) => `${i.name} (${i.quantity} ${i.unit})`);
  const soon = items.filter((i) => i.expiresSoon && i.status !== "out").map((i) => i.name);
  const parts = [
    out.length ? `Out: ${out.join(", ")}.` : null,
    low.length ? `Running low: ${low.join(", ")}.` : null,
    soon.length ? `Use soon: ${soon.join(", ")}.` : null,
    `${items.length} ${items.length === 1 ? "item" : "items"} recorded. This is only what residents recorded, not a count of the shelves.`,
  ];
  return { summary: parts.filter(Boolean).join(" "), pantry: items };
}
