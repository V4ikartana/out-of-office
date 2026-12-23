"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/server/auth";
import { mcpConfig } from "@/server/mcp/config";
import { createSupabaseServerClient } from "@/server/supabase/server";

const back = (q: string): never => redirect(`/profile/agents?${q}`);

/** Switch AI agents on or off for yourself (D-081). Off also disconnects every app and drops waiting drafts. */
export async function setAgentConsent(form: FormData): Promise<void> {
  const me = await requireMember();
  const on = form.get("on") === "1";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_mcp_consent", { p_household: me.householdId, p_on: on, p_version: mcpConfig().consentVersion });
  if (error) back("error=failed");
  if (!on) {
    const { data: grants } = await supabase.auth.oauth.listGrants();
    for (const g of grants ?? []) await supabase.auth.oauth.revokeGrant({ clientId: g.client.id });
  }
  const resume = z.string().regex(/^[A-Za-z0-9_-]{8,200}$/).safeParse(form.get("authorizationId"));
  if (on && resume.success) redirect(`/oauth/consent?authorization_id=${encodeURIComponent(resume.data)}`);
  back(on ? "on=1" : "off=1");
}

/** Disconnect one AI app: its tokens stop working and it must ask again. */
export async function disconnectAgent(form: FormData): Promise<void> {
  await requireMember();
  const id = z.string().min(1).max(100).safeParse(form.get("clientId"));
  if (!id.success) back("error=failed");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.oauth.revokeGrant({ clientId: id.data! });
  back(error ? "error=failed" : "disconnected=1");
}
