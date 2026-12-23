import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthShell } from "@/components/brand";
import { AGENTS_COPY } from "@/lib/copy";
import { requireMember } from "@/server/auth";
import { mcpConfig } from "@/server/mcp/config";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { decideAgentConnection } from "./actions";
import { AuthorizationId } from "./request-id";

export const metadata: Metadata = { title: "Connect an AI agent" };

/** Where Supabase's OAuth server sends a resident when their AI app asks to connect (D-081). */
export default function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  return (
    <AuthShell title={AGENTS_COPY.consentTitle} subtitle={AGENTS_COPY.consentSub}>
      <Suspense fallback={<div className="h-48" />}>
        <ConsentBody searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

const Problem = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="rounded-2xl bg-surface p-4">
    {children}
  </p>
);

async function ConsentBody({ searchParams }: { searchParams: PageProps<"/oauth/consent">["searchParams"] }) {
  const sp = await searchParams;
  const id = AuthorizationId.safeParse(sp.authorization_id);
  if (!id.success) return <Problem>This link is missing the connection request. Start again from your AI app.</Problem>;
  const me = await requireMember();
  const supabase = await createSupabaseServerClient();

  const { data: on } = await supabase.rpc("mcp_enabled_for", { p_household: me.householdId, p_version: mcpConfig().consentVersion });
  if (on !== true)
    return (
      <div className="flex flex-col gap-4">
        <p>AI agents are switched off for you. Switch them on first, then come back here.</p>
        <a
          href={`/profile/agents?authorization_id=${encodeURIComponent(id.data)}`}
          className="flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink"
        >
          Open AI agents settings
        </a>
      </div>
    );

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id.data);
  if (error || !data)
    return <Problem>This request has expired or was already answered. Start again from your AI app.</Problem>;
  if (!("authorization_id" in data)) redirect(data.redirect_url); // already allowed earlier

  let host = data.redirect_uri;
  try {
    host = new URL(data.redirect_uri).host;
  } catch {}
  return (
    <div className="flex flex-col gap-5">
      {sp.error ? <Problem>That didn&apos;t go through. Try again, or start again from your AI app.</Problem> : null}
      <section className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
        <p className="text-sm text-muted">App asking</p>
        <p className="text-lg font-semibold break-words">{data.client.name || "An unnamed app"}</p>
        <p className="text-sm text-muted break-all">Sends you back to {host}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">If you allow it, it can:</h2>
        <ul className="list-disc space-y-1 pl-5">
          {AGENTS_COPY.canDo.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
        <p className="text-sm text-muted">{AGENTS_COPY.cannotDo}</p>
        <p className="text-sm text-muted">You can disconnect it any time in Profile, AI agents.</p>
      </section>
      <form action={decideAgentConnection} className="flex flex-col gap-3">
        <input type="hidden" name="authorizationId" value={data.authorization_id} />
        <button name="decision" value="allow" className="h-12 rounded-xl bg-accent font-semibold text-accent-ink">
          Allow
        </button>
        <button name="decision" value="deny" className="h-12 rounded-xl border border-line-strong font-semibold">
          Don&apos;t allow
        </button>
      </form>
      <p className="text-sm text-muted">Signed in as {me.displayName}. Only allow apps you started connecting yourself.</p>
    </div>
  );
}
