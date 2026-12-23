import "server-only";
import { canConfirmTogether, verifyActionToken, type DraftPreview } from "@/domain/ai";
import type { Member } from "@/server/auth";
import { aiConfig } from "@/server/ai/config";
import { createSupabaseServerClient } from "@/server/supabase/server";

export type ConfirmOutcome = "executed" | "expired" | "failed" | "draft";

/**
 * Runs one draft the resident confirmed. The signed token must match this resident, household, draft and payload
 * (FSD-AI-02-AC4). Shared by the Intern's buttons and the MCP server's in-chat confirm (D-081).
 * `quietOnly`: for "Confirm all", which only quiet drafts may use; re-checked here, never trusted (D-077).
 */
export async function confirmDraft(me: Member, proposalId: string, token: string, quietOnly = false): Promise<ConfirmOutcome> {
  const supabase = await createSupabaseServerClient();
  const { data: p } = await supabase
    .from("action_proposals")
    .select("id, payload_hash, tool_name, payload, preview")
    .eq("id", proposalId)
    .maybeSingle();
  if (!p) return "draft";
  if (quietOnly && !canConfirmTogether(p.tool_name as string, p.payload, p.preview as DraftPreview)) return "draft";
  const check = verifyActionToken(
    token,
    { userId: me.userId, householdId: me.householdId, proposalId, payloadHash: p.payload_hash as string },
    aiConfig().actionSecret,
    new Date(),
  );
  if (!check.ok) return check.reason === "expired" ? "expired" : "draft";
  const { data, error } = await supabase
    .rpc("execute_action_proposal", { p_id: proposalId, p_hash: p.payload_hash as string })
    .single<{ status: string }>();
  if (error) return "draft";
  return data!.status === "executed" ? "executed" : data!.status === "expired" ? "expired" : data!.status === "failed" ? "failed" : "draft";
}
