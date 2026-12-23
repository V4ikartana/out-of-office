import { describe, expect, it } from "vitest";
import {
  buildGroceryItem,
  canMoveGrocery,
  findDuplicate,
  formatQuantity,
  groceryExpensePreset,
  groceryKey,
  isQuantity,
  type ListedGrocery,
} from "@/domain/groceries";
import {
  MOVE_IN_CATEGORIES,
  MOVE_IN_TEMPLATE,
  buildTask,
  canMoveTask,
  moveInProgress,
  needsVolunteer,
} from "@/domain/move-in";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

describe("grocery items (FSD §6.2)", () => {
  it("normalises names for duplicate detection", () => {
    expect(groceryKey("  Tomatoes ")).toBe("tomato");
    expect(groceryKey("Eggs")).toBe("egg");
    expect(groceryKey("Milk")).toBe("milk");
    expect(groceryKey("glass")).toBe("glass");
    expect(groceryKey("Peaches")).toBe("peach");
    expect(groceryKey("Basmati   Rice")).toBe("basmati rice");
  });

  it("validates quantities without floats", () => {
    expect(isQuantity("1")).toBe(true);
    expect(isQuantity("0.5")).toBe(true);
    expect(isQuantity("9999")).toBe(true);
    expect(isQuantity("0")).toBe(false);
    expect(isQuantity("0.000")).toBe(false);
    expect(isQuantity("10000")).toBe(false);
    expect(isQuantity("1.2345")).toBe(false);
    expect(formatQuantity("2.500")).toBe("2.5");
    expect(formatQuantity("1.000")).toBe("1");
  });

  it("builds an item, defaulting quantity to 1", () => {
    const r = buildGroceryItem({
      name: "Milk",
      quantity: "",
      unit: "l",
      category: "dairy",
      note: "",
      private: false,
    });
    expect(r.ok && r.item).toMatchObject({
      name: "Milk",
      key: "milk",
      quantity: "1",
      unit: "l",
    });
    const bad = buildGroceryItem({
      name: "",
      quantity: "-1",
      unit: "bucket",
      category: "x",
      note: "",
      private: false,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok)
      expect(bad.errors.map((e) => e.field).sort()).toEqual([
        "category",
        "name",
        "quantity",
        "unit",
      ]);
  });

  it("'Milk 1 l' when 'milk 1 l' is needed is a duplicate (FSD-CART-01-AC2); other units, lists and bought items aren't", () => {
    const list: ListedGrocery[] = [
      {
        id: "1",
        name: "milk",
        quantity: "1.000",
        unit: "l",
        status: "needed",
        private: false,
      },
      {
        id: "2",
        name: "Milk",
        quantity: "2",
        unit: "pack",
        status: "needed",
        private: false,
      },
      {
        id: "3",
        name: "Bread",
        quantity: "1",
        unit: "pcs",
        status: "bought",
        private: false,
      },
    ];
    expect(
      findDuplicate({ key: "milk", unit: "l", private: false }, list)?.id,
    ).toBe("1");
    expect(
      findDuplicate({ key: "milk", unit: "l", private: true }, list),
    ).toBeNull();
    expect(
      findDuplicate({ key: "bread", unit: "pcs", private: false }, list),
    ).toBeNull();
  });

  it("follows the state machine; a linked bought item can't be undone (FSD-CART-01-AC3)", () => {
    expect(canMoveGrocery("needed", "in_cart", { linked: false })).toBe(true);
    expect(canMoveGrocery("in_cart", "needed", { linked: false })).toBe(true);
    expect(canMoveGrocery("bought", "in_cart", { linked: false })).toBe(true);
    expect(canMoveGrocery("bought", "in_cart", { linked: true })).toBe(false);
    expect(canMoveGrocery("bought", "removed", { linked: false })).toBe(false);
    expect(
      canMoveGrocery("removed", "needed", { linked: false, removedDaysAgo: 8 }),
    ).toBe(false);
  });

  it("prefills an item-split grocery expense from bought items, skipping linked and private ones", () => {
    const p = groceryExpensePreset(
      [
        {
          id: "1",
          name: "Milk",
          quantity: "2.000",
          unit: "l",
          purchaserId: B,
          linked: false,
          private: false,
        },
        {
          id: "2",
          name: "Eggs",
          quantity: "12",
          unit: "pcs",
          purchaserId: B,
          linked: false,
          private: false,
        },
        {
          id: "3",
          name: "Bread",
          quantity: "1",
          unit: "pcs",
          purchaserId: B,
          linked: true,
          private: false,
        },
        {
          id: "4",
          name: "Shampoo",
          quantity: "1",
          unit: "pcs",
          purchaserId: B,
          linked: false,
          private: true,
        },
      ],
      { meId: A, memberIds: [A, B, C] },
    );
    expect(p.itemIds).toEqual(["1", "2"]);
    expect(p.payerId).toBe(B);
    expect(p.items.map((i) => i.label)).toEqual(["Milk (2 l)", "Eggs (12)"]);
    expect(p.items[0].participants).toEqual([A, B, C]);
  });
});

describe("move-in checklist (FSD §4.4)", () => {
  it("covers all 11 BRD areas with at least one starter task (FSD-ONB-01-AC1)", () => {
    const areas = MOVE_IN_CATEGORIES.map((c) => c.category).filter(
      (c) => c !== "other",
    );
    expect(areas).toHaveLength(11);
    for (const a of areas)
      expect(MOVE_IN_TEMPLATE.some((t) => t.category === a)).toBe(true);
    // No amounts, names or dates in the template.
    for (const t of MOVE_IN_TEMPLATE) expect(t.title).not.toMatch(/₹|\d{2}/);
  });

  it("follows the task state machine", () => {
    expect(canMoveTask("todo", "in_progress")).toBe(true);
    expect(canMoveTask("todo", "done")).toBe(false);
    expect(canMoveTask("in_progress", "done")).toBe(true);
    expect(canMoveTask("blocked", "in_progress")).toBe(true);
    expect(canMoveTask("done", "in_progress")).toBe(true);
    expect(canMoveTask("done", "cancelled")).toBe(false);
    expect(canMoveTask("cancelled", "todo")).toBe(false);
  });

  it("validates tasks; a past due date is refused unless it was already set", () => {
    expect(
      buildTask(
        {
          title: "Book movers",
          category: "moving",
          dueDate: "2026-12-20",
          notes: "",
        },
        { today: "2026-12-16" },
      ).ok,
    ).toBe(true);
    expect(
      buildTask(
        {
          title: "Book movers",
          category: "moving",
          dueDate: "2026-12-01",
          notes: "",
        },
        { today: "2026-12-16" },
      ).ok,
    ).toBe(false);
    expect(
      buildTask(
        {
          title: "Book movers",
          category: "moving",
          dueDate: "2026-12-01",
          notes: "",
        },
        { today: "2026-12-16", previousDueDate: "2026-12-01" },
      ).ok,
    ).toBe(true);
    const bad = buildTask(
      { title: "x", category: "nope", dueDate: "2026-13-01", notes: "" },
      { today: "2026-12-16" },
    );
    expect(bad.ok).toBe(false);
  });

  it("shows household-level progress and flags overdue unowned tasks", () => {
    const p = moveInProgress([
      { category: "wifi", status: "done" },
      { category: "wifi", status: "todo" },
      { category: "wifi", status: "cancelled" },
      { category: "lease", status: "in_progress" },
    ]);
    expect(p).toEqual([
      { category: "lease", label: "Lease", done: 0, total: 1 },
      { category: "wifi", label: "Wi-Fi", done: 1, total: 2 },
    ]);
    expect(
      needsVolunteer(
        { ownerId: null, dueDate: "2026-12-10", status: "todo" },
        "2026-12-16",
      ),
    ).toBe(true);
    expect(
      needsVolunteer(
        { ownerId: A, dueDate: "2026-12-10", status: "todo" },
        "2026-12-16",
      ),
    ).toBe(false);
    expect(
      needsVolunteer(
        { ownerId: null, dueDate: "2026-12-20", status: "todo" },
        "2026-12-16",
      ),
    ).toBe(false);
  });
});
