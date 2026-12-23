import type { NextRequest } from "next/server";
import {
  cashbackCsv,
  expensesCsv,
  exportFilename,
  isExportDataset,
  ledgerCsv,
  settlementsCsv,
  splitsCsv,
} from "@/domain/finance";
import { istMonthOf, istToday, isMonth } from "@/lib/dates";
import { currentUser, requireMember } from "@/server/auth";
import {
  expensesForExport,
  householdCashback,
  householdResidents,
  ledgerJournals,
  settlementsForExport,
} from "@/server/finance/queries";

/**
 * CSV export (FSD §5.4.4). Generated on request from RLS-scoped reads, streamed with
 * `private, no-store`, never stored. GET only; nothing here writes.
 */
export async function GET(request: NextRequest) {
  // Answer a signed-out fetch with 401 rather than an HTML redirect into a .csv download.
  if (!(await currentUser()))
    return new Response("Sign in first.", {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  const me = await requireMember();

  const dataset = request.nextUrl.searchParams.get("dataset") ?? "";
  const monthParam = request.nextUrl.searchParams.get("month");
  if (!isExportDataset(dataset))
    return new Response("Unknown export.", { status: 400 });
  if (monthParam !== null && !isMonth(monthParam))
    return new Response("Month must look like 2026-12.", { status: 400 });
  const month = monthParam;

  const residents = await householdResidents(me.householdId);
  const nameOf = (id: string) =>
    residents.find((r) => r.userId === id)?.displayName ?? "Former resident";

  let body: string;
  switch (dataset) {
    case "expenses":
      body = expensesCsv(
        await expensesForExport(me.householdId, month),
        nameOf,
      );
      break;
    case "splits":
      body = splitsCsv(await expensesForExport(me.householdId, month), nameOf);
      break;
    case "ledger":
      body = ledgerCsv(
        await ledgerJournals(me.householdId, { only: month }),
        nameOf,
      );
      break;
    case "settlements": {
      const rows = await settlementsForExport(me.householdId);
      body = settlementsCsv(
        month ? rows.filter((s) => istMonthOf(s.createdAt) === month) : rows,
        nameOf,
      );
      break;
    }
    case "cashback": {
      const rows = (await householdCashback(me.householdId)).slice().reverse();
      body = cashbackCsv(
        month ? rows.filter((r) => r.expenseDate.slice(0, 7) === month) : rows,
        nameOf,
      );
      break;
    }
  }

  const filename = exportFilename(dataset, month, istToday(new Date()));
  // A UTF-8 byte-order mark so Excel shows ₹ and names in other scripts correctly.
  return new Response("\uFEFF" + body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
