/**
 * Pantry (FSD §6.3, BR-CART-02). Demo fixtures only (D-015).
 */
import { describe, expect, it } from "vitest";
import { buildPantryItem, expiringSoon, pantryStatus } from "@/domain/pantry";

const base = { name: "Rice", quantity: "2", unit: "kg", lowThreshold: "", expiryDate: "", location: "kitchen" };

describe("pantry", () => {
  it("takes a name, a quantity of zero or more, an optional threshold and expiry", () => {
    expect(buildPantryItem(base, "2026-12-16")).toEqual({
      ok: true,
      item: { name: "Rice", key: "rice", quantity: "2", unit: "kg", lowThreshold: null, expiryDate: null, location: "kitchen" },
    });
    expect(buildPantryItem({ ...base, quantity: "0", lowThreshold: "0.5", expiryDate: "2027-01-02" }, "2026-12-16")).toMatchObject({
      ok: true, item: { quantity: "0", lowThreshold: "0.5", expiryDate: "2027-01-02" },
    });
    expect(buildPantryItem({ ...base, name: " " }, "2026-12-16")).toMatchObject({ ok: false, field: "name" });
    expect(buildPantryItem({ ...base, quantity: "-1" }, "2026-12-16")).toMatchObject({ ok: false, field: "quantity" });
    expect(buildPantryItem({ ...base, unit: "barrel" }, "2026-12-16")).toMatchObject({ ok: false, field: "unit" });
    expect(buildPantryItem({ ...base, location: "garage" }, "2026-12-16")).toMatchObject({ ok: false, field: "location" });
    expect(buildPantryItem({ ...base, expiryDate: "2025-01-01" }, "2026-12-16")).toMatchObject({ ok: false, field: "expiryDate" });
  });

  it("derives in stock, low and out from the quantity and threshold", () => {
    expect(pantryStatus({ quantity: "3", lowThreshold: "1", archived: false })).toBe("in_stock");
    expect(pantryStatus({ quantity: "1", lowThreshold: "1", archived: false })).toBe("low");
    expect(pantryStatus({ quantity: "0.000", lowThreshold: null, archived: false })).toBe("out");
    expect(pantryStatus({ quantity: "5", lowThreshold: null, archived: false })).toBe("in_stock");
    expect(pantryStatus({ quantity: "0", lowThreshold: "1", archived: true })).toBe("archived");
  });

  it("flags items expiring within two days, or already past", () => {
    expect(expiringSoon("2026-12-18", "2026-12-16")).toBe(true);
    expect(expiringSoon("2026-12-19", "2026-12-16")).toBe(false);
    expect(expiringSoon("2026-12-10", "2026-12-16")).toBe(true);
    expect(expiringSoon(null, "2026-12-16")).toBe(false);
  });
});
