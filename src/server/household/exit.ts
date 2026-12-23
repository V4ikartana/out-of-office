import "server-only";
import { cache } from "react";
import type { ExitStatus } from "@/domain/exit";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Moving-out cases in the household (RLS: current residents, plus the leaver's own case). */

export interface ExitCase {
  id: string;
  leavingMember: string;
  moveOut: string;
  noticeGivenOn: string;
  status: ExitStatus;
  proposalId: string | null;
  depositProposalId: string | null;
  depositSettledAt: string | null;
  notes: string | null;
  items: { item: string; done: boolean; note: string | null; updatedBy: string }[];
}

export const exitCases = cache(async (householdId: string): Promise<ExitCase[]> => {
  const supabase = await createSupabaseServerClient();
  const [cases, items] = await Promise.all([
    supabase
      .from("exit_cases")
      .select("id, leaving_member, move_out, notice_given_on, status, proposal_id, deposit_proposal_id, deposit_settled_at, notes")
      .eq("household_id", householdId)
      .order("created_at", { ascending: false }),
    supabase.from("exit_items").select("case_id, item, done, note, updated_by").eq("household_id", householdId),
  ]);
  if (cases.error) throw new Error(`Could not load moving-out cases: ${cases.error.message}`);
  if (items.error) throw new Error(`Could not load the checklist: ${items.error.message}`);
  return (cases.data ?? []).map((c) => ({
    id: c.id as string,
    leavingMember: c.leaving_member as string,
    moveOut: c.move_out as string,
    noticeGivenOn: c.notice_given_on as string,
    status: c.status as ExitStatus,
    proposalId: (c.proposal_id as string | null) ?? null,
    depositProposalId: (c.deposit_proposal_id as string | null) ?? null,
    depositSettledAt: (c.deposit_settled_at as string | null) ?? null,
    notes: (c.notes as string | null) ?? null,
    items: (items.data ?? [])
      .filter((i) => i.case_id === c.id)
      .map((i) => ({ item: i.item as string, done: Boolean(i.done), note: (i.note as string | null) ?? null, updatedBy: i.updated_by as string })),
  }));
});

export async function exitCheck(caseId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .rpc("exit_status_check", { p_case: caseId })
    .single<{ balance_paise: number | string; items_left: number; assets_owned: number; on_rent_plan: boolean }>();
  if (error) throw new Error(`Could not check the settlement: ${error.message}`);
  return { balancePaise: Number(data.balance_paise), itemsLeft: data.items_left, assetsOwned: data.assets_owned, onRentPlan: data.on_rent_plan };
}
