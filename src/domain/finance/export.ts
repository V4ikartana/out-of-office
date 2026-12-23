/**
 * CSV exports (FSD §5.4.4): expenses, splits, ledger entries, settlements, cashback.
 * Amounts appear twice: rupees with two decimals and exact paise. Dates are IST.
 * Pure: the route handler loads rows through RLS and streams the result; nothing is stored.
 */
import { formatIstDateTime } from "@/lib/dates";
import { text, toCsv } from "@/lib/csv";
import { categoryLabel } from "./expense-form";
import { paiseToInput, type Paise } from "./money";
import { paymentMethodLabel } from "./settlement-form";
import { journalKindLabel, type StatementJournal } from "./statement";

export const EXPORT_DATASETS = [
  {
    dataset: "expenses",
    label: "Expenses",
    hint: "One row per expense, with who paid.",
  },
  {
    dataset: "splits",
    label: "Splits",
    hint: "One row per person per expense: each share.",
  },
  {
    dataset: "ledger",
    label: "Ledger entries",
    hint: "Every balance movement. Each journal adds up to zero.",
  },
  {
    dataset: "settlements",
    label: "Payments",
    hint: "Settle-up payments and their status.",
  },
  {
    dataset: "cashback",
    label: "Cashback",
    hint: "Expected and credited cashback per expense.",
  },
] as const;

export type ExportDataset = (typeof EXPORT_DATASETS)[number]["dataset"];

export function isExportDataset(v: string): v is ExportDataset {
  return EXPORT_DATASETS.some((d) => d.dataset === v);
}

export function exportFilename(
  dataset: ExportDataset,
  month: string | null,
  today: string,
): string {
  return `ooo-${dataset}-${month ?? `all-to-${today}`}.csv`;
}

type NameOf = (userId: string) => string;

export interface ExportExpense {
  id: string;
  title: string;
  category: string;
  expenseDate: string;
  totalPaise: Paise;
  status: string;
  splitMethod: string;
  notes: string | null;
  createdAt: string;
  payers: { userId: string; amountPaise: Paise }[];
  shares: { userId: string; sharePaise: Paise }[];
}

export function expensesCsv(
  rows: readonly ExportExpense[],
  nameOf: NameOf,
): string {
  return toCsv(
    [
      "expense_id",
      "date",
      "title",
      "category",
      "status",
      "total_rupees",
      "total_paise",
      "split_method",
      "paid_by",
      "notes",
      "added_at_ist",
    ],
    rows.map((x) => [
      x.id,
      x.expenseDate,
      text(x.title),
      categoryLabel(x.category),
      x.status,
      paiseToInput(x.totalPaise),
      x.totalPaise,
      x.splitMethod,
      text(
        x.payers
          .map((p) => `${nameOf(p.userId)} ${paiseToInput(p.amountPaise)}`)
          .join("; "),
      ),
      text(x.notes),
      formatIstDateTime(x.createdAt),
    ]),
  );
}

export function splitsCsv(
  rows: readonly ExportExpense[],
  nameOf: NameOf,
): string {
  return toCsv(
    [
      "expense_id",
      "date",
      "title",
      "status",
      "member",
      "share_rupees",
      "share_paise",
      "paid_rupees",
      "paid_paise",
    ],
    rows.flatMap((x) => {
      const ids = [
        ...new Set([
          ...x.shares.map((s) => s.userId),
          ...x.payers.map((p) => p.userId),
        ]),
      ];
      return ids.map((id) => {
        const share = x.shares.find((s) => s.userId === id)?.sharePaise ?? 0;
        const paid = x.payers.find((p) => p.userId === id)?.amountPaise ?? 0;
        return [
          x.id,
          x.expenseDate,
          text(x.title),
          x.status,
          text(nameOf(id)),
          paiseToInput(share),
          share,
          paiseToInput(paid),
          paid,
        ];
      });
    }),
  );
}

export interface ExportJournal extends StatementJournal {
  sourceType: string;
  sourceId: string | null;
}

export function ledgerCsv(
  rows: readonly ExportJournal[],
  nameOf: NameOf,
): string {
  return toCsv(
    [
      "journal_id",
      "period",
      "kind",
      "kind_label",
      "posted_at_ist",
      "source_type",
      "source_id",
      "member",
      "amount_rupees",
      "amount_paise",
      "memo",
    ],
    rows.flatMap((j) =>
      j.entries.map((e) => [
        j.id,
        j.period.slice(0, 7),
        j.kind,
        journalKindLabel(j.kind),
        formatIstDateTime(j.createdAt),
        j.sourceType,
        j.sourceId,
        text(nameOf(e.userId)),
        paiseToInput(e.amountPaise),
        e.amountPaise,
        text(j.memo),
      ]),
    ),
  );
}

export interface ExportSettlement {
  id: string;
  fromUser: string;
  toUser: string;
  amountPaise: Paise;
  method: string;
  reference: string | null;
  status: string;
  disputeReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export function settlementsCsv(
  rows: readonly ExportSettlement[],
  nameOf: NameOf,
): string {
  return toCsv(
    [
      "payment_id",
      "recorded_at_ist",
      "from",
      "to",
      "amount_rupees",
      "amount_paise",
      "method",
      "status",
      "note",
      "dispute_reason",
      "confirmed_at_ist",
    ],
    rows.map((s) => [
      s.id,
      formatIstDateTime(s.createdAt),
      text(nameOf(s.fromUser)),
      text(nameOf(s.toUser)),
      paiseToInput(s.amountPaise),
      s.amountPaise,
      paymentMethodLabel(s.method),
      s.status,
      text(s.reference),
      text(s.disputeReason),
      s.confirmedAt ? formatIstDateTime(s.confirmedAt) : null,
    ]),
  );
}

export interface ExportCashback {
  id: string;
  expenseId: string;
  expenseTitle: string;
  expenseDate: string;
  recipientId: string;
  program: string | null;
  rateBp: number | null;
  expectedPaise: Paise | null;
  creditedPaise: Paise;
  status: string;
  confirmedAt: string | null;
}

function bpToPercent(bp: number): string {
  return `${Math.trunc(bp / 100)}.${String(bp % 100).padStart(2, "0")}`;
}

export function cashbackCsv(
  rows: readonly ExportCashback[],
  nameOf: NameOf,
): string {
  return toCsv(
    [
      "reward_id",
      "expense_id",
      "expense_date",
      "expense_title",
      "received_by",
      "program",
      "rate_percent",
      "expected_rupees",
      "expected_paise",
      "credited_rupees",
      "credited_paise",
      "status",
      "last_confirmed_at_ist",
    ],
    rows.map((r) => [
      r.id,
      r.expenseId,
      r.expenseDate,
      text(r.expenseTitle),
      text(nameOf(r.recipientId)),
      text(r.program),
      r.rateBp == null ? null : bpToPercent(r.rateBp),
      r.expectedPaise == null ? null : paiseToInput(r.expectedPaise),
      r.expectedPaise,
      paiseToInput(r.creditedPaise),
      r.creditedPaise,
      r.status,
      r.confirmedAt ? formatIstDateTime(r.confirmedAt) : null,
    ]),
  );
}
