import { describe, expect, it } from "vitest";
import {
  buildCashbackCredit,
  buildCashbackReversal,
  buildExpectedCashback,
  cashbackHeadroom,
  formatRate,
  hasFilters,
  filtersToQuery,
  matchesExpense,
  parseExpenseFilters,
  type CashbackExpense,
  type FilterableExpense,
} from "@/domain/finance";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

const electricity: CashbackExpense = {
  id: "11111111-1111-4111-8111-111111111111",
  total: 300_000,
  payers: [{ memberId: A, amount: 300_000 }],
  split: { method: "equal", participants: [A, B, C] },
  status: "posted",
  creditedOnExpense: 0,
};

describe("expected cashback", () => {
  const ctx = {
    meId: A,
    expense: electricity,
    existingRecipientIds: [] as string[],
  };

  it("works out a rate, rounding down so it never overstates the saving", () => {
    const r = buildExpectedCashback(
      { program: "Demo card 1", mode: "percent", value: "10" },
      ctx,
    );
    expect(r).toEqual({
      ok: true,
      reward: { program: "Demo card 1", rateBp: 1000, expectedPaise: 30_000 },
    });
    const odd = buildExpectedCashback(
      { program: "", mode: "percent", value: "0.33" },
      { ...ctx, expense: { ...electricity, total: 1_000 } },
    );
    expect(odd.ok && odd.reward.expectedPaise).toBe(3);
  });

  it("takes a plain amount with no programme name", () => {
    const r = buildExpectedCashback(
      { program: "  ", mode: "amount", value: "250" },
      ctx,
    );
    expect(r).toEqual({
      ok: true,
      reward: { program: null, rateBp: null, expectedPaise: 25_000 },
    });
  });

  it("refuses non-payers, duplicates, card numbers, zero and too much", () => {
    const errs = (r: ReturnType<typeof buildExpectedCashback>) =>
      r.ok ? [] : r.errors.map((e) => e.message);
    expect(
      errs(
        buildExpectedCashback(
          { program: "", mode: "amount", value: "10" },
          { ...ctx, meId: B },
        ),
      ),
    ).toContain(
      "Only someone who paid for this expense can add cashback on it.",
    );
    expect(
      errs(
        buildExpectedCashback(
          { program: "", mode: "amount", value: "10" },
          { ...ctx, existingRecipientIds: [A] },
        ),
      )[0],
    ).toMatch(/already added/);
    expect(
      errs(
        buildExpectedCashback(
          { program: "4111 1111 1111 1111", mode: "amount", value: "10" },
          ctx,
        ),
      ),
    ).toContain("Please don't store card numbers here.");
    expect(
      errs(
        buildExpectedCashback(
          { program: "", mode: "percent", value: "0" },
          ctx,
        ),
      )[0],
    ).toMatch(/more than 0%/);
    expect(
      errs(
        buildExpectedCashback(
          { program: "", mode: "percent", value: "101" },
          ctx,
        ),
      )[0],
    ).toMatch(/at most 100%/);
    expect(
      errs(
        buildExpectedCashback(
          { program: "", mode: "amount", value: "3000.01" },
          ctx,
        ),
      )[0],
    ).toMatch(/more than the expense has left/);
    expect(
      errs(
        buildExpectedCashback(
          { program: "", mode: "amount", value: "1.234" },
          ctx,
        ),
      )[0],
    ).toBe("Paise only go to two decimal places.");
  });

  it("refuses a reversed expense", () => {
    const r = buildExpectedCashback(
      { program: "", mode: "amount", value: "10" },
      { ...ctx, expense: { ...electricity, status: "reversed" } },
    );
    expect(r.ok).toBe(false);
  });
});

describe("crediting and clawing back", () => {
  const reward = {
    id: "r1",
    recipientId: A,
    creditedPaise: 0,
    status: "expected",
  };

  it("₹300 on ₹3,000 split three ways moves ₹100 to each sharer (FSD-FIN-03-AC1)", () => {
    const r = buildCashbackCredit(
      { amount: "300" },
      { meId: A, reward, expense: electricity },
    );
    expect(r).toEqual({
      ok: true,
      delta: 30_000,
      entries: [
        { user_id: A, amount_paise: -20_000 },
        { user_id: B, amount_paise: 10_000 },
        { user_id: C, amount_paise: 10_000 },
      ],
    });
  });

  it("caps credits at what's left across every reward on the expense", () => {
    const expense = { ...electricity, creditedOnExpense: 290_000 };
    expect(cashbackHeadroom(expense)).toBe(10_000);
    const r = buildCashbackCredit(
      { amount: "100.01" },
      { meId: A, reward, expense },
    );
    expect(r.ok ? null : r.errors[0].message).toBe(
      "Cashback can't be more than what's left on the expense (₹100.00).",
    );
  });

  it("only the recipient acts", () => {
    const r = buildCashbackCredit(
      { amount: "1" },
      { meId: B, reward, expense: electricity },
    );
    expect(r.ok ? null : r.errors[0].message).toMatch(
      /Only the person who received/,
    );
  });

  it("a claw-back is limited to what this reward was credited, and is the exact opposite", () => {
    const credited = { ...reward, creditedPaise: 30_000, status: "credited" };
    const expense = { ...electricity, creditedOnExpense: 30_000 };
    expect(
      buildCashbackReversal(
        { amount: "300.01" },
        { meId: A, reward: credited, expense },
      ).ok,
    ).toBe(false);
    const r = buildCashbackReversal(
      { amount: "300" },
      { meId: A, reward: credited, expense },
    );
    expect(r.ok && r.entries).toEqual([
      { user_id: A, amount_paise: 20_000 },
      { user_id: B, amount_paise: -10_000 },
      { user_id: C, amount_paise: -10_000 },
    ]);
    expect(
      buildCashbackReversal(
        { amount: "1" },
        { meId: A, reward, expense: electricity },
      ).ok,
    ).toBe(false);
  });

  it("formats rates with integer maths", () => {
    expect([
      formatRate(2500),
      formatRate(250),
      formatRate(1),
      formatRate(1050),
    ]).toEqual(["25%", "2.5%", "0.01%", "10.5%"]);
  });
});

describe("expense filters and search", () => {
  const members = [A, B, C];
  const wifi: FilterableExpense = {
    title: "Wi-Fi December",
    category: "wifi",
    expenseDate: "2026-12-03",
    status: "posted",
    payers: [{ userId: A }],
    shares: [
      { userId: A, sharePaise: 100 },
      { userId: B, sharePaise: 100 },
    ],
  };

  it("drops anything that isn't a known value", () => {
    const f = parseExpenseFilters(
      {
        month: "2026-13",
        category: "yachts",
        member: "someone",
        status: "deleted",
        q: "  wi   fi  ",
      },
      { memberIds: members },
    );
    expect(f).toEqual({
      month: null,
      category: null,
      member: null,
      status: null,
      q: "wi fi",
    });
    expect(hasFilters(f)).toBe(true);
    expect(
      parseExpenseFilters({ q: "x".repeat(200) }, { memberIds: members }).q,
    ).toHaveLength(60);
    expect(
      parseExpenseFilters(
        { month: ["2026-12", "2026-11"] },
        { memberIds: members },
      ).month,
    ).toBe("2026-12");
  });

  it("matches month, category, status, member involvement and every search word", () => {
    const f = parseExpenseFilters(
      {
        month: "2026-12",
        category: "wifi",
        status: "posted",
        member: B,
        q: "december WI",
      },
      { memberIds: members },
    );
    expect(matchesExpense(wifi, f)).toBe(true);
    expect(matchesExpense(wifi, { ...f, member: C })).toBe(false);
    expect(matchesExpense(wifi, { ...f, month: "2026-11" })).toBe(false);
    expect(matchesExpense(wifi, { ...f, q: "electricity" })).toBe(false);
    expect(matchesExpense(wifi, { ...f, status: "reversed" })).toBe(false);
  });

  it("a payer who carries no share still counts as involved", () => {
    const f = parseExpenseFilters({ member: A }, { memberIds: members });
    expect(
      matchesExpense({ ...wifi, shares: [{ userId: B, sharePaise: 200 }] }, f),
    ).toBe(true);
  });

  it("builds a query string with only the filters that are set", () => {
    expect(
      filtersToQuery(parseExpenseFilters({}, { memberIds: members })),
    ).toBe("");
    expect(
      filtersToQuery(
        parseExpenseFilters(
          { month: "2026-12", q: "a b" },
          { memberIds: members },
        ),
      ),
    ).toBe("?month=2026-12&q=a+b");
  });
});
