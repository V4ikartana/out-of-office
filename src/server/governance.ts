import "server-only";
import { cache } from "react";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface Decision {
  id: string;
  kind: string;
  title: string;
  description: string | null;
  status: string;
  payload: Record<string, unknown>;
  payloadHash: string;
  required: string[];
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  votes: {
    userId: string;
    response: "approve" | "reject";
    comment: string | null;
    respondedAt: string;
  }[];
}

/**
 * Every proposal in the household, newest first (FSD-GOV-02-AC7: history stays viewable).
 * Open proposals past their deadline are marked expired first: silence is never approval.
 */
export const decisions = cache(
  async (householdId: string): Promise<Decision[]> => {
    const supabase = await createSupabaseServerClient();
    await supabase.rpc("expire_due_proposals", { p_household: householdId });
    const { data, error } = await supabase
      .from("proposals")
      .select(
        "id, kind, title, description, status, payload, payload_hash, required_approvers, created_by, created_at, expires_at, decided_at",
      )
      .eq("household_id", householdId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(`Could not load decisions: ${error.message}`);
    const ids = (data ?? []).map((p) => p.id as string);
    const votes = ids.length
      ? await supabase
          .from("proposal_votes")
          .select("proposal_id, user_id, response, comment, responded_at")
          .in("proposal_id", ids)
      : { data: [], error: null };
    if (votes.error)
      throw new Error(`Could not load votes: ${votes.error.message}`);
    return (data ?? []).map((p) => ({
      id: p.id as string,
      kind: p.kind as string,
      title: p.title as string,
      description: (p.description as string | null) ?? null,
      status: p.status as string,
      payload: (p.payload as Record<string, unknown> | null) ?? {},
      payloadHash: p.payload_hash as string,
      required: (p.required_approvers as string[]) ?? [],
      createdBy: p.created_by as string,
      createdAt: p.created_at as string,
      expiresAt: p.expires_at as string,
      decidedAt: (p.decided_at as string | null) ?? null,
      votes: (votes.data ?? [])
        .filter((v) => v.proposal_id === p.id)
        .map((v) => ({
          userId: v.user_id as string,
          response: v.response as "approve" | "reject",
          comment: (v.comment as string | null) ?? null,
          respondedAt: v.responded_at as string,
        })),
    }));
  },
);

export interface RulesVersion {
  version: number;
  body: string;
  effectiveFrom: string;
  proposalId: string | null;
  createdAt: string;
}

/** All versions of the house rules, and who has accepted which (household-visible consents). */
export const houseRules = cache(async (householdId: string) => {
  const supabase = await createSupabaseServerClient();
  const [rules, consents] = await Promise.all([
    supabase
      .from("house_rules")
      .select("version, body_md, effective_from, proposal_id, created_at")
      .eq("household_id", householdId)
      .order("version", { ascending: false }),
    supabase
      .from("consent_records")
      .select("user_id, document_version")
      .eq("household_id", householdId)
      .eq("kind", "house_rules")
      .is("withdrawn_at", null),
  ]);
  if (rules.error)
    throw new Error(`Could not load house rules: ${rules.error.message}`);
  if (consents.error)
    throw new Error(`Could not load acceptances: ${consents.error.message}`);
  const versions = (rules.data ?? []).map((r): RulesVersion => ({
    version: r.version as number,
    body: r.body_md as string,
    effectiveFrom: r.effective_from as string,
    proposalId: (r.proposal_id as string | null) ?? null,
    createdAt: r.created_at as string,
  }));
  const accepted = new Map<string, string[]>();
  for (const c of consents.data ?? []) {
    const list = accepted.get(c.user_id as string) ?? [];
    list.push(c.document_version as string);
    accepted.set(c.user_id as string, list);
  }
  return {
    versions,
    current: versions[0] ?? null,
    acceptedBy: (userId: string) => accepted.get(userId) ?? [],
  };
});

/** The rent plan a rent proposal belongs to, for the link to its full preview. */
export async function rentAllocationFor(
  proposalId: string,
): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("rent_allocations")
    .select("id")
    .eq("proposal_id", proposalId)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}
