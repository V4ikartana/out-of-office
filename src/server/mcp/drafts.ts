import "server-only";
import { signActionToken, type DraftPreview } from "@/domain/ai";
import type { Member } from "@/server/auth";
import { aiConfig } from "@/server/ai/config";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface AgentDraft {
  id: string;
  status: "pending" | "executed" | "cancelled" | "expired" | "failed";
  preview: DraftPreview;
  expiresAt: string;
  error: string | null;
  /** Signed confirm token while the draft can still run; null otherwise. */
  token: string | null;
}

/** One of this resident's own drafts from an AI agent (D-081), or null for anything else. */
export async function agentDraft(me: Member, id: string): Promise<AgentDraft | null> {
  const supabase = await createSupabaseServerClient();
  const { data: p } = await supabase
    .from("action_proposals")
    .select("id, status, preview, payload_hash, expires_at, error, user_id, ai_threads(source)")
    .eq("id", id)
    .maybeSingle();
  const source = (p?.ai_threads as unknown as { source: string } | null)?.source;
  if (!p || p.user_id !== me.userId || source !== "agent") return null;
  const expiresAt = p.expires_at as string;
  const live = p.status === "pending" && new Date(expiresAt).getTime() > Date.now();
  const secret = aiConfig().actionSecret;
  return {
    id: p.id as string,
    status: (p.status === "pending" && !live ? "expired" : p.status) as AgentDraft["status"],
    preview: p.preview as DraftPreview,
    expiresAt,
    error: (p.error as string | null) ?? null,
    token:
      live && secret.length >= 32
        ? signActionToken(
            {
              userId: me.userId,
              householdId: me.householdId,
              proposalId: p.id as string,
              payloadHash: p.payload_hash as string,
              exp: Math.floor(new Date(expiresAt).getTime() / 1000),
            },
            secret,
          )
        : null,
  };
}
