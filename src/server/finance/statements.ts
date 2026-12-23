import "server-only";
import { createHash } from "node:crypto";
import { buildStatement } from "@/domain/finance";
import { canonicalJson, statementSettled, statementSnapshot, type StatementSnapshot } from "@/domain/finance/statement-snapshot";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { householdResidents, ledgerJournals, listExpenses } from "./queries";

/** The statement for a month, worked out from the ledger, plus its canonical snapshot and hash (D-061). */
export async function monthStatement(householdId: string, month: string) {
  const [residents, journals, expenses] = await Promise.all([
    householdResidents(householdId),
    ledgerJournals(householdId, { upTo: month }),
    listExpenses(householdId, { month }),
  ]);
  const st = buildStatement({ month, journals, expenses, memberIds: residents.map((r) => r.userId) });
  const snapshot = statementSnapshot(st);
  const hash = createHash("sha256").update(canonicalJson(snapshot)).digest("hex");
  return { st, snapshot, hash, residents };
}

export interface Issued {
  hash: string;
  issuedAt: string;
  issuedBy: string;
  body: StatementSnapshot;
  settled: boolean;
}

/** The issued snapshot for a month, if any, and whether later confirmed settlements have cleared it. */
export async function issuedStatement(householdId: string, month: string): Promise<Issued | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("statement_snapshots")
    .select("hash, issued_at, issued_by, body")
    .eq("household_id", householdId)
    .eq("period", `${month}-01`)
    .maybeSingle();
  if (!data) return null;
  const body = data.body as StatementSnapshot;
  const after = (await ledgerJournals(householdId)).filter((j) => j.kind === "settlement" && j.period > `${month}-01`);
  const paid = new Map<string, number>();
  for (const j of after) for (const e of j.entries) paid.set(e.userId, (paid.get(e.userId) ?? 0) + e.amountPaise);
  return {
    hash: data.hash as string,
    issuedAt: data.issued_at as string,
    issuedBy: data.issued_by as string,
    body,
    settled: statementSettled(body.balances, paid),
  };
}
