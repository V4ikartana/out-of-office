/**
 * Asset registry (BR-ASSET-01, FSD §6.8). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import {
  buildAsset,
  buildDisposal,
  buildOwners,
  dispositionStatus,
  proceedsEntries,
  sameOwners,
  warrantyEndingSoon,
} from "@/domain/assets";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const members = [A, B, C];

describe("owners (FSD-ASSET-01-AC1)", () => {
  it("turns percentages into basis points that total 100.00%", () => {
    expect(buildOwners([{ userId: A, percent: "100" }], members)).toEqual({ ok: true, owners: [{ userId: A, shareBp: 10000 }] });
    expect(buildOwners([{ userId: A, percent: "33.34" }, { userId: B, percent: "33.33" }, { userId: C, percent: "33.33" }], members)).toMatchObject({ ok: true });
  });

  it("refuses totals other than 100%, zero shares, repeats and non-residents", () => {
    expect(buildOwners([{ userId: A, percent: "50" }], members)).toMatchObject({ ok: false, message: /100%/ });
    expect(buildOwners([{ userId: A, percent: "100" }, { userId: B, percent: "0" }], members)).toMatchObject({ ok: false });
    expect(buildOwners([{ userId: A, percent: "50" }, { userId: A, percent: "50" }], members)).toMatchObject({ ok: false });
    expect(buildOwners([{ userId: "someone", percent: "100" }], members)).toMatchObject({ ok: false });
    expect(buildOwners([], members)).toMatchObject({ ok: false });
  });

  it("compares owner sets regardless of order", () => {
    expect(sameOwners([{ userId: A, shareBp: 5000 }, { userId: B, shareBp: 5000 }], [{ userId: B, shareBp: 5000 }, { userId: A, shareBp: 5000 }])).toBe(true);
    expect(sameOwners([{ userId: A, shareBp: 10000 }], [{ userId: B, shareBp: 10000 }])).toBe(false);
  });
});

describe("recording an asset", () => {
  it("validates the details and parses the cost", () => {
    const r = buildAsset(
      { name: " Fridge ", category: "appliance", cost: "18,500", purchaseDate: "2026-11-02", warrantyUntil: "2027-11-02", condition: "good", location: "kitchen", notes: "" },
      { today: "2026-12-16" },
    );
    expect(r).toEqual({
      ok: true,
      asset: { name: "Fridge", category: "appliance", costPaise: 1850000, purchaseDate: "2026-11-02", warrantyUntil: "2027-11-02", condition: "good", location: "kitchen", notes: null },
    });
    expect(buildAsset({ name: "", category: "appliance", cost: "", purchaseDate: "", warrantyUntil: "", condition: "good", location: "kitchen", notes: "" }, { today: "2026-12-16" })).toMatchObject({ ok: false, field: "name" });
    expect(buildAsset({ name: "Sofa", category: "furniture", cost: "", purchaseDate: "2027-01-01", warrantyUntil: "", condition: "good", location: "living_room", notes: "" }, { today: "2026-12-16" })).toMatchObject({ ok: false, field: "purchaseDate" });
    expect(buildAsset({ name: "Sofa", category: "boat", cost: "", purchaseDate: "", warrantyUntil: "", condition: "good", location: "living_room", notes: "" }, { today: "2026-12-16" })).toMatchObject({ ok: false, field: "category" });
  });

  it("flags a warranty ending within 30 days", () => {
    expect(warrantyEndingSoon("2027-01-10", "2026-12-16")).toBe(true);
    expect(warrantyEndingSoon("2027-02-10", "2026-12-16")).toBe(false);
    expect(warrantyEndingSoon("2026-12-01", "2026-12-16")).toBe(false); // already ended
    expect(warrantyEndingSoon(null, "2026-12-16")).toBe(false);
  });
});

describe("disposal and sale money (FSD-ASSET-01-AC3)", () => {
  const owners = [
    { userId: A, shareBp: 3334 },
    { userId: B, shareBp: 3333 },
    { userId: C, shareBp: 3333 },
  ];

  it("splits sale money by share with deterministic rounding, and balances", () => {
    const entries = proceedsEntries({ assetId: "asset-1", total: 1000, holderId: A, owners });
    const sum = entries.reduce((n, e) => n + e.amountPaise, 0);
    expect(sum).toBe(0);
    // The person holding the money owes the others their shares.
    const byUser = Object.fromEntries(entries.map((e) => [e.userId, e.amountPaise]));
    expect(byUser[B] + byUser[C]).toBe(-byUser[A]);
    expect([byUser[B], byUser[C]].every((v) => v === 333 || v === 334)).toBe(true);
    expect(proceedsEntries({ assetId: "asset-1", total: 1000, holderId: A, owners })).toEqual(entries);
  });

  it("needs no journal when the holder owns all of it, or nothing was received", () => {
    expect(proceedsEntries({ assetId: "x", total: 5000, holderId: A, owners: [{ userId: A, shareBp: 10000 }] })).toEqual([]);
    expect(proceedsEntries({ assetId: "x", total: 0, holderId: A, owners })).toEqual([]);
  });

  it("asks for money only when sold, and maps the outcome to a status", () => {
    expect(buildDisposal({ type: "sold", date: "2026-12-15", proceeds: "6,000", holderId: B }, { today: "2026-12-16", members })).toEqual({
      ok: true,
      disposal: { type: "sold", date: "2026-12-15", proceedsPaise: 600000, holderId: B },
    });
    expect(buildDisposal({ type: "sold", date: "2026-12-15", proceeds: "", holderId: B }, { today: "2026-12-16", members })).toMatchObject({ ok: false, field: "proceeds" });
    expect(buildDisposal({ type: "donated", date: "2026-12-15", proceeds: "", holderId: "" }, { today: "2026-12-16", members })).toMatchObject({
      ok: true,
      disposal: { proceedsPaise: 0, holderId: null },
    });
    expect(buildDisposal({ type: "donated", date: "2026-12-20", proceeds: "", holderId: "" }, { today: "2026-12-16", members })).toMatchObject({ ok: false, field: "date" });
    expect(dispositionStatus("sold")).toBe("disposed");
    expect(dispositionStatus("taken_by_owner")).toBe("transferred");
  });
});
