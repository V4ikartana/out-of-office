"use server";
import { redirect } from "next/navigation";
import { requireMember } from "@/server/auth";
import { mcpConfig } from "@/server/mcp/config";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { AuthorizationId } from "./request-id";

/** Allow or deny an AI agent's connection request (D-081). Allowing needs agents switched on for this resident. */
export async function decideAgentConnection(form: FormData): Promise<void> {
  const me = await requireMember();
  const id = AuthorizationId.safeParse(form.get("authorizationId"));
  if (!id.success) redirect("/oauth/consent?error=request");
  const back = `/oauth/consent?authorization_id=${encodeURIComponent(id.data)}`;
  const allow = form.get("decision") === "allow";
  const supabase = await createSupabaseServerClient();
  if (allow) {
    const { data: on } = await supabase.rpc("mcp_enabled_for", { p_household: me.householdId, p_version: mcpConfig().consentVersion });
    if (on !== true) redirect(back);
  }
  const { data, error } = allow
    ? await supabase.auth.oauth.approveAuthorization(id.data, { skipBrowserRedirect: true })
    : await supabase.auth.oauth.denyAuthorization(id.data, { skipBrowserRedirect: true });
  if (error || !data?.redirect_url) redirect(`${back}&error=decision`);
  redirect(data.redirect_url);
}
