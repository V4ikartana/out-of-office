import { describe, expect, it } from "vitest";
import {
  buildStatement,
  cashbackCsv,
  expensesCsv,
  exportFilename,
  isExportDataset,
  ledgerCsv,
  paiseToInput,
  splitsCsv,
  statementText,
  formatPaise,
  type ExportJournal,
  type StatementExpense,
} from "@/domain/finance";
import { csvField, text, toCsv } from "@/lib/csv";
import { addMonths, formatIstDateTime, isMonth, istMonthOf } from "@/lib/dates";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const ids = [A, B, C];

function j(
  id: string,
  kind: string,
  period: string,
  entries: [string, number][],
  createdAt = `${period.slice(0, 7)}-10T06:00:00Z`,
): ExportJournal {
  return {
    id,
    kind,
    period,
    createdAt,
    memo: null,
    sourceType: kind === "settlement" ? "settlement" : "expense",
    sourceId: null,
    entries: entries.map(([userId, amountPaise]) => ({ userId, amountPaise })),
  };
}

// FSD §5.6 Example 4 shape: January expense, settled; February cashback adjustment.
const journals = [
  j("j1", "expense", "2027-01-01", [
    [A, 66_667],
    [B, -33_334],
    [C, -33_333],
  ]),
  j(
    "j2",
    "settlement",
    "2027-01-01",
    [
      [B, 33_334],
      [A, -33_334],
    ],
    "2027-01-20T06:00:00Z",
  ),
  j(
    "j3",
    "settlement",
    "2027-01-01",
    [
      [C, 33_333],
      [A, -33_333],
    ],
    "2027-01-21T06:00:00Z",
  ),
  j("j5", "cashback_adjustment", "2027-02-01", [
    [A, -16_667],
    [B, 8_334],
    [C, 8_333],
  ]),
];

const expenses: StatementExpense[] = [
  {
    id: "x1",
    category: "wifi",
    expenseDate: "2027-01-05",
    totalPaise: 100_000,
    status: "posted",
    shares: [
      { userId: A, sharePaise: 33_333 },
      { userId: B, sharePaise: 33_334 },
      { userId: C, sharePaise: 33_333 },
    ],
  },
  {
    id: "x2",
    category: "groceries",
    expenseDate: "2027-01-06",
    totalPaise: 50_000,
    status: "reversed",
    shares: [{ userId: A, sharePaise: 50_000 }],
  },
];

describe("monthly statement (FSD §5.4.3)", () => {
  it("January: expense and both payments net everyone to zero", () => {
    const st = buildStatement({
      month: "2027-01",
      journals,
      expenses,
      memberIds: ids,
    });
    expect([...st.opening.values()]).toEqual([0, 0, 0]);
    expect(ids.map((id) => st.closing.get(id))).toEqual([0, 0, 0]);
    expect(st.plan).toEqual([]);
    expect(st.byKind.map((k) => [k.kind, k.count])).toEqual([
      ["expense", 1],
      ["settlement", 2],
    ]);
    expect(st.journals.map((x) => x.id)).toEqual(["j1", "j2", "j3"]);
  });

  it("February opens square and books the late cashback as an adjustment (FSD Example 4)", () => {
    const st = buildStatement({
      month: "2027-02",
      journals,
      expenses,
      memberIds: ids,
    });
    expect(ids.map((id) => st.opening.get(id))).toEqual([0, 0, 0]);
    expect(ids.map((id) => st.closing.get(id))).toEqual([
      -16_667, 8_334, 8_333,
    ]);
    expect(st.plan).toEqual([
      { from: A, to: B, amount: 8_334 },
      { from: A, to: C, amount: 8_333 },
    ]);
    expect(st.byKind[0].label).toBe("Cashback after closing");
  });

  it("is repeatable and ignores later months", () => {
    const first = buildStatement({
      month: "2027-01",
      journals,
      expenses,
      memberIds: ids,
    });
    const again = buildStatement({
      month: "2027-01",
      journals: [...journals].reverse(),
      expenses,
      memberIds: ids,
    });
    expect(again.closing).toEqual(first.closing);
    expect(again.journals.map((x) => x.id)).toEqual(
      first.journals.map((x) => x.id),
    );
  });

  it("spending counts posted expenses dated in the month and leaves reversed ones out", () => {
    const st = buildStatement({
      month: "2027-01",
      journals,
      expenses,
      memberIds: ids,
    });
    expect(st.spending.total).toBe(100_000);
    expect(st.spending.byCategory).toEqual([
      { category: "wifi", total: 100_000 },
    ]);
    expect(st.spending.shareOf.get(B)).toBe(33_334);
  });

  it("refuses an unbalanced journal and a malformed month", () => {
    expect(() =>
      buildStatement({
        month: "2027-01",
        journals: [j("bad", "expense", "2027-01-01", [[A, 1]])],
        expenses: [],
        memberIds: ids,
      }),
    ).toThrow(/unbalanced/);
    expect(() =>
      buildStatement({
        month: "2027-13",
        journals: [],
        expenses: [],
        memberIds: ids,
      }),
    ).toThrow();
  });

  it("copy text names everyone and the settle-up", () => {
    const st = buildStatement({
      month: "2027-02",
      journals,
      expenses,
      memberIds: ids,
    });
    const names: Record<string, string> = {
      [A]: "Demo Resident A",
      [B]: "Demo Resident B",
      [C]: "Demo Resident C",
    };
    const t = statementText(st, {
      monthLabel: "February 2027",
      nameOf: (id) => names[id],
      money: formatPaise,
      live: true,
    });
    expect(t).toContain("OOO statement: February 2027 (in progress)");
    expect(t).toContain("Demo Resident A pays Demo Resident B ₹83.34");
    expect(t).toContain("Demo Resident B: +₹83.34");
  });
});

describe("CSV writer (RFC 4180)", () => {
  it("quotes commas, quotes and line breaks; ends lines with CRLF", () => {
    expect(
      toCsv(
        ["a", "b"],
        [
          ["x,y", 'say "hi"'],
          ["line\nbreak", 3],
        ],
      ),
    ).toBe('a,b\r\n"x,y","say ""hi"""\r\n"line\nbreak",3\r\n');
  });

  it("guards typed text against spreadsheet formulas but keeps negative numbers numeric", () => {
    expect(csvField(text('=HYPERLINK("x")'))).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvField(text("+91 call"))).toBe("'+91 call");
    expect(csvField(text("@sum"))).toBe("'@sum");
    expect(csvField(-50)).toBe("-50");
    expect(csvField("-0.50")).toBe("-0.50");
    expect(csvField(null)).toBe("");
  });

  it("rejects ragged rows", () => {
    expect(() => toCsv(["a", "b"], [["only one"]])).toThrow();
  });
});

const names = (id: string) =>
  ({ [A]: "Demo Resident A", [B]: "Demo Resident B", [C]: "Demo Resident C" })[
    id
  ] ?? "Former resident";

describe("finance exports (FSD §5.4.4)", () => {
  it("ledger CSV: one row per entry, and each journal's paise add up to zero (FSD-FIN-04-AC6)", () => {
    const csv = ledgerCsv(journals, names);
    const rows = csv
      .trim()
      .split("\r\n")
      .slice(1)
      .map((r) => r.split(","));
    expect(rows).toHaveLength(10);
    const byJournal = new Map<string, number>();
    for (const r of rows)
      byJournal.set(r[0], (byJournal.get(r[0]) ?? 0) + Number(r[9]));
    expect([...byJournal.values()]).toEqual([0, 0, 0, 0]);
    expect(rows[0].slice(1, 4)).toEqual([
      "2027-01",
      "expense",
      "Shared expenses",
    ]);
    expect(rows[0][8]).toBe("666.67");
    expect(rows[1][8]).toBe("-333.34");
  });

  const x = {
    id: "x1",
    title: "=cmd|' /C calc'!A0",
    category: "wifi",
    expenseDate: "2027-01-05",
    totalPaise: 100_000,
    status: "posted",
    splitMethod: "equal",
    notes: "Demo note, with comma",
    createdAt: "2027-01-05T04:30:00Z",
    payers: [{ userId: A, amountPaise: 100_000 }],
    shares: [
      { userId: A, sharePaise: 33_333 },
      { userId: B, sharePaise: 33_334 },
      { userId: C, sharePaise: 33_333 },
    ],
  };

  it("expenses CSV: rupees and paise columns, IST times, guarded titles", () => {
    const [header, row] = expensesCsv([x], names).trim().split("\r\n");
    expect(header).toBe(
      "expense_id,date,title,category,status,total_rupees,total_paise,split_method,paid_by,notes,added_at_ist",
    );
    expect(row).toContain("'=cmd");
    expect(row).toContain(",1000.00,100000,equal,Demo Resident A 1000.00,");
    expect(row).toContain('"Demo note, with comma"');
    expect(row.endsWith("2027-01-05 10:00")).toBe(true);
  });

  it("splits CSV: shares add up to the expense", () => {
    const rows = splitsCsv([x], names).trim().split("\r\n").slice(1);
    expect(rows).toHaveLength(3);
    expect(
      rows.map((r) => Number(r.split(",")[6])).reduce((s, v) => s + v, 0),
    ).toBe(100_000);
  });

  it("cashback CSV shows the rate as a percentage without floats", () => {
    const row = cashbackCsv(
      [
        {
          id: "r1",
          expenseId: "x1",
          expenseTitle: "Wi-Fi",
          expenseDate: "2027-01-05",
          recipientId: A,
          program: null,
          rateBp: 2500,
          expectedPaise: 25_000,
          creditedPaise: 25_000,
          status: "credited",
          confirmedAt: null,
        },
      ],
      names,
    )
      .trim()
      .split("\r\n")[1];
    expect(row).toBe(
      "r1,x1,2027-01-05,Wi-Fi,Demo Resident A,,25.00,250.00,25000,250.00,25000,credited,",
    );
  });

  it("knows its datasets and names files", () => {
    expect(isExportDataset("ledger")).toBe(true);
    expect(isExportDataset("../etc")).toBe(false);
    expect(exportFilename("ledger", "2027-01", "2027-02-03")).toBe(
      "ooo-ledger-2027-01.csv",
    );
    expect(exportFilename("expenses", null, "2027-02-03")).toBe(
      "ooo-expenses-all-to-2027-02-03.csv",
    );
  });
});

describe("month and amount helpers", () => {
  it("paiseToInput handles negatives below a rupee", () => {
    expect(paiseToInput(-50)).toBe("-0.50");
    expect(paiseToInput(-12_345)).toBe("-123.45");
    expect(paiseToInput(5)).toBe("0.05");
  });

  it("formats IST times and months", () => {
    expect(formatIstDateTime("2026-12-31T20:00:00Z")).toBe("2027-01-01 01:30");
    expect(istMonthOf("2026-12-31T20:00:00Z")).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(isMonth("2026-12")).toBe(true);
    expect(isMonth("2026-00")).toBe(false);
    expect(isMonth("2026-1")).toBe(false);
  });
});
