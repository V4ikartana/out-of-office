/**
 * Asset registry (BR-ASSET-01, FSD §6.8). Pure. No presumed transfer: owners and disposal change
 * only through an `asset_change` proposal every current (and proposed) owner approves. Sale money is
 * split by share with the D-003 allocation; the database checks the split before posting it.
 */
import { allocate, MoneyError, parsePercent, parseRupees, type Paise } from "@/domain/finance";
import { addDays, isIsoDate } from "@/lib/dates";
import { CARD_NUMBER_MESSAGE, ID_NUMBER_MESSAGE, containsCardNumber, containsIdNumber } from "@/lib/sensitive";

export const ASSET_CATEGORIES = [
  { category: "furniture", label: "Furniture" },
  { category: "appliance", label: "Appliance" },
  { category: "electronics", label: "Electronics" },
  { category: "kitchen", label: "Kitchen" },
  { category: "decor", label: "Decor" },
  { category: "other", label: "Other" },
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number]["category"];

export const CONDITIONS = [
  { condition: "new", label: "New" },
  { condition: "good", label: "Good" },
  { condition: "fair", label: "Fair" },
  { condition: "poor", label: "Poor" },
  { condition: "broken", label: "Broken" },
] as const;
export type AssetCondition = (typeof CONDITIONS)[number]["condition"];

export const LOCATIONS = [
  { location: "living_room", label: "Living room" },
  { location: "kitchen", label: "Kitchen" },
  { location: "balcony", label: "Balcony" },
  { location: "common_other", label: "Elsewhere in the flat" },
  { location: "private_room", label: "Someone's room" },
] as const;
export type AssetLocation = (typeof LOCATIONS)[number]["location"];

export const ASSET_STATUSES = [
  { status: "active", label: "In use" },
  { status: "for_replacement", label: "Due for replacing" },
  { status: "disposed", label: "Gone" },
  { status: "transferred", label: "Taken by an owner" },
] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number]["status"];

export const DISPOSITIONS = [
  { type: "sold", label: "Sold" },
  { type: "donated", label: "Given away" },
  { type: "discarded", label: "Thrown out" },
  { type: "taken_by_owner", label: "An owner took it" },
] as const;
export type DispositionType = (typeof DISPOSITIONS)[number]["type"];

const label = <T extends Record<string, string>>(list: readonly T[], key: keyof T, value: string) =>
  (list.find((x) => x[key] === value)?.label as string | undefined) ?? value;
export const assetCategoryLabel = (v: string) => label(ASSET_CATEGORIES, "category", v);
export const conditionLabel = (v: string) => label(CONDITIONS, "condition", v);
export const locationLabel = (v: string) => label(LOCATIONS, "location", v);
export const assetStatusLabel = (v: string) => label(ASSET_STATUSES, "status", v);
export const dispositionLabel = (v: string) => label(DISPOSITIONS, "type", v);

export const dispositionStatus = (t: DispositionType): AssetStatus => (t === "taken_by_owner" ? "transferred" : "disposed");

type Result<T, F extends string> = ({ ok: true } & T) | { ok: false; field: F; message: string };

const sensitive = (t: string) =>
  containsCardNumber(t) ? CARD_NUMBER_MESSAGE : containsIdNumber(t) ? ID_NUMBER_MESSAGE : null;

// ── Owners ───────────────────────────────────────────────────────────────────
export interface Owner {
  userId: string;
  shareBp: number;
}

/** Percent strings → basis points. At least one owner, each above 0%, all residents, total exactly 100.00%. */
export function buildOwners(
  input: { userId: string; percent: string }[],
  memberIds: readonly string[],
): { ok: true; owners: Owner[] } | { ok: false; message: string } {
  if (input.length === 0) return { ok: false, message: "Choose at least one owner." };
  const owners: Owner[] = [];
  for (const o of input) {
    if (!memberIds.includes(o.userId)) return { ok: false, message: "Owners must be people living here." };
    if (owners.some((x) => x.userId === o.userId)) return { ok: false, message: "Each owner appears once." };
    let bp: number;
    try {
      bp = parsePercent(o.percent || "0");
    } catch {
      return { ok: false, message: "Shares are percentages with up to two decimals, like 33.33." };
    }
    if (bp <= 0) return { ok: false, message: "Every owner needs a share above 0%. Leave out anyone who owns none of it." };
    owners.push({ userId: o.userId, shareBp: bp });
  }
  const total = owners.reduce((n, o) => n + o.shareBp, 0);
  if (total !== 10000) return { ok: false, message: `Shares must add up to 100%. They add up to ${(total / 100).toFixed(2)}%.` };
  return { ok: true, owners };
}

export function sameOwners(a: readonly Owner[], b: readonly Owner[]): boolean {
  const key = (xs: readonly Owner[]) =>
    [...xs].sort((x, y) => (x.userId < y.userId ? -1 : 1)).map((o) => `${o.userId}:${o.shareBp}`).join("|");
  return key(a) === key(b);
}

export const formatShare = (bp: number) => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;

// ── Recording an asset ───────────────────────────────────────────────────────
export interface AssetDraft {
  name: string;
  category: AssetCategory;
  costPaise: Paise | null;
  purchaseDate: string | null;
  warrantyUntil: string | null;
  condition: AssetCondition;
  location: AssetLocation;
  notes: string | null;
}

type AssetField = "name" | "category" | "cost" | "purchaseDate" | "warrantyUntil" | "condition" | "location" | "notes";

export function buildAsset(
  input: {
    name: string;
    category: string;
    cost: string;
    purchaseDate: string;
    warrantyUntil: string;
    condition: string;
    location: string;
    notes: string;
  },
  { today }: { today: string },
): Result<{ asset: AssetDraft }, AssetField> {
  const name = input.name.trim();
  if (name.length < 1 || name.length > 80) return { ok: false, field: "name", message: "Name it in up to 80 characters." };
  if (sensitive(name)) return { ok: false, field: "name", message: sensitive(name)! };
  if (!ASSET_CATEGORIES.some((c) => c.category === input.category)) return { ok: false, field: "category", message: "Choose a category." };
  let costPaise: Paise | null = null;
  if (input.cost.trim()) {
    try {
      costPaise = parseRupees(input.cost.trim());
    } catch (e) {
      if (!(e instanceof MoneyError)) throw e;
      return { ok: false, field: "cost", message: "Enter the price in rupees, like 18,500." };
    }
    if (costPaise <= 0 || costPaise > 1_00_00_000_00) return { ok: false, field: "cost", message: "Enter a price between ₹1 and ₹1 crore." };
  }
  const purchaseDate = input.purchaseDate || null;
  if (purchaseDate && (!isIsoDate(purchaseDate) || purchaseDate > today))
    return { ok: false, field: "purchaseDate", message: "The purchase date can't be in the future." };
  const warrantyUntil = input.warrantyUntil || null;
  if (warrantyUntil && (!isIsoDate(warrantyUntil) || (purchaseDate && warrantyUntil < purchaseDate)))
    return { ok: false, field: "warrantyUntil", message: "The warranty ends after it was bought." };
  if (!CONDITIONS.some((c) => c.condition === input.condition)) return { ok: false, field: "condition", message: "Choose its condition." };
  if (!LOCATIONS.some((l) => l.location === input.location)) return { ok: false, field: "location", message: "Choose where it is." };
  const notes = input.notes.trim();
  if (notes.length > 500) return { ok: false, field: "notes", message: "Keep notes under 500 characters." };
  if (sensitive(notes)) return { ok: false, field: "notes", message: sensitive(notes)! };
  return {
    ok: true,
    asset: {
      name,
      category: input.category as AssetCategory,
      costPaise,
      purchaseDate,
      warrantyUntil,
      condition: input.condition as AssetCondition,
      location: input.location as AssetLocation,
      notes: notes || null,
    },
  };
}

/** FSD §6.8: reminder 30 days before the warranty ends. Shown to owners on the asset list. */
export function warrantyEndingSoon(until: string | null, today: string): boolean {
  return !!until && until >= today && until <= addDays(today, 30);
}

// ── Disposal ─────────────────────────────────────────────────────────────────
export interface DisposalDraft {
  type: DispositionType;
  date: string;
  proceedsPaise: Paise;
  /** Who holds the sale money (owes the other owners their shares). Only when sold for money. */
  holderId: string | null;
}

export function buildDisposal(
  input: { type: string; date: string; proceeds: string; holderId: string },
  { today, members }: { today: string; members: readonly string[] },
): Result<{ disposal: DisposalDraft }, "type" | "date" | "proceeds" | "holder"> {
  if (!DISPOSITIONS.some((d) => d.type === input.type)) return { ok: false, field: "type", message: "Choose what happened to it." };
  if (!isIsoDate(input.date) || input.date > today || input.date < addDays(today, -366))
    return { ok: false, field: "date", message: "Choose a date in the last year, not in the future." };
  const type = input.type as DispositionType;
  if (type !== "sold") return { ok: true, disposal: { type, date: input.date, proceedsPaise: 0, holderId: null } };
  let proceeds: Paise;
  try {
    proceeds = parseRupees(input.proceeds.trim() || "x");
  } catch {
    return { ok: false, field: "proceeds", message: "Enter what it sold for, in rupees." };
  }
  if (proceeds <= 0 || proceeds > 1_00_00_000_00) return { ok: false, field: "proceeds", message: "Enter what it sold for, in rupees." };
  if (!members.includes(input.holderId)) return { ok: false, field: "holder", message: "Choose who has the money." };
  return { ok: true, disposal: { type, date: input.date, proceedsPaise: proceeds, holderId: input.holderId } };
}

/** Each owner's share of the sale money (D-003 rounding, seeded by the asset id). */
export function proceedsShares(assetId: string, total: Paise, owners: readonly Owner[]): Map<string, Paise> {
  return allocate(total, owners.map((o) => ({ id: o.userId, weight: o.shareBp })), `asset:${assetId}`);
}

/**
 * Ledger entries for sale money (+ the household owes the person, − the person owes): the holder owes
 * each other owner their share. Balanced by construction; empty when nobody else is owed anything.
 */
export function proceedsEntries(args: {
  assetId: string;
  total: Paise;
  holderId: string;
  owners: readonly Owner[];
}): { userId: string; amountPaise: Paise }[] {
  if (args.total <= 0) return [];
  const shares = proceedsShares(args.assetId, args.total, args.owners);
  const owed = [...shares].filter(([id, p]) => id !== args.holderId && p > 0);
  if (owed.length === 0) return [];
  const toHolder = owed.reduce((n, [, p]) => n + p, 0);
  return [{ userId: args.holderId, amountPaise: -toHolder }, ...owed.map(([userId, amountPaise]) => ({ userId, amountPaise }))];
}

/**
 * Ownership shares from an expense's split (FSD §6.8, D-072): each person's share of the cost becomes their
 * share of the asset, as percent strings for the form. Largest remainder to exactly 100.00% (D-003).
 */
export function ownerPercentsFromSplit(shares: readonly { userId: string; sharePaise: number }[], seed: string): Record<string, string> {
  const parts = shares.filter((s) => s.sharePaise > 0).map((s) => ({ id: s.userId, weight: s.sharePaise }));
  if (!parts.length) return {};
  const bp = allocate(10_000, parts, seed);
  return Object.fromEntries([...bp].map(([id, b]) => [id, (b / 100).toFixed(2).replace(/\.00$/, "")]));
}
