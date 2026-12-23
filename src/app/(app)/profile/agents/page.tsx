import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { Banner, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { AGENTS_COPY } from "@/lib/copy";
import { requirePublicEnv } from "@/lib/env";
import { formatIstDateTime } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { mcpConfig } from "@/server/mcp/config";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { disconnectAgent, setAgentConsent } from "./actions";
import { CopyField } from "./copy-field";

export const metadata = { title: "AI agents" };

export default function AgentsPage(props: PageProps<"/profile/agents">) {
  return (
    <>
      <PageHeader label={AGENTS_COPY.title}>
        <p className="text-muted">
          Connect your own AI app, like Claude, so it can look things up in OOO and draft changes for you to confirm.
        </p>
      </PageHeader>
      <Suspense fallback={<div className="h-40 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Body searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/profile/agents">["searchParams"] }) {
  const [me, sp] = await Promise.all([requireMember(), searchParams]);
  const cfg = mcpConfig();
  if (!cfg.enabled)
    return <Banner tone="warn">AI agents aren&apos;t set up on this OOO yet, so there&apos;s nothing to switch on.</Banner>;

  const supabase = await createSupabaseServerClient();
  const { data: on } = await supabase.rpc("mcp_enabled_for", { p_household: me.householdId, p_version: cfg.consentVersion });
  const resume = typeof sp.authorization_id === "string" ? sp.authorization_id : "";
  const address = `${requirePublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/mcp`;

  return (
    <>
      {sp.on ? <Banner>AI agents are on for you.</Banner> : null}
      {sp.off ? <Banner>AI agents are off. Every app was disconnected and waiting drafts were dropped.</Banner> : null}
      {sp.disconnected ? <Banner>Disconnected.</Banner> : null}
      {sp.error ? <Banner tone="warn">That didn&apos;t work. Please try again.</Banner> : null}

      <section className="card flex flex-col gap-3 rounded-3xl p-5" aria-labelledby="agents-consent">
        <h2 id="agents-consent" className="font-semibold">
          {on ? "On for you" : "Off for you"}
        </h2>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {AGENTS_COPY.canDo.map((l) => (
            <li key={l}>{l}</li>
          ))}
          <li>{AGENTS_COPY.cannotDo}</li>
          <li>Your AI app&apos;s company sees what it reads from OOO for you, under that company&apos;s own terms.</li>
          <li>This is just for you. Each resident decides for themselves.</li>
        </ul>
        <form action={setAgentConsent}>
          <input type="hidden" name="on" value={on ? "0" : "1"} />
          {resume ? <input type="hidden" name="authorizationId" value={resume} /> : null}
          <button className={on ? secondaryButton : primaryButton}>{on ? "Switch off and disconnect all" : "Switch on for me"}</button>
        </form>
      </section>

      {on ? (
        <>
          {resume ? (
            <Link href={`/oauth/consent?authorization_id=${encodeURIComponent(resume)}`} className={primaryButton + " flex items-center justify-center"}>
              Continue connecting your app
            </Link>
          ) : null}
          <section className="card flex flex-col gap-3 rounded-3xl p-5" aria-labelledby="agents-connect">
            <h2 id="agents-connect" className="font-semibold">
              Connect an app
            </h2>
            <p className="text-sm text-muted">
              In your AI app, add a custom connector with this address. It will ask you to sign in to OOO and allow it.
            </p>
            <CopyField label="Connector address" value={address} />
          </section>
          <Suspense fallback={<div className="h-24 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
            <Connected />
          </Suspense>
          <Suspense fallback={null}>
            <Waiting userId={me.userId} />
          </Suspense>
        </>
      ) : null}
    </>
  );
}

async function Connected() {
  const supabase = await createSupabaseServerClient();
  const { data: grants, error } = await supabase.auth.oauth.listGrants();
  return (
    <section className="card flex flex-col gap-3 rounded-3xl p-5" aria-labelledby="agents-connected">
      <h2 id="agents-connected" className="font-semibold">
        Connected apps
      </h2>
      {error ? <p className="text-sm text-muted">Couldn&apos;t load the list right now.</p> : null}
      {!error && !grants?.length ? <p className="text-sm text-muted">None yet.</p> : null}
      <ul className="flex flex-col gap-3">
        {(grants ?? []).map((g) => (
          <li key={g.client.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium break-words">{g.client.name || "An unnamed app"}</p>
              <p className="text-xs text-muted">Connected {formatIstDateTime(g.granted_at)}</p>
            </div>
            <form action={disconnectAgent}>
              <input type="hidden" name="clientId" value={g.client.id} />
              <button className="min-h-11 rounded-xl border border-line-strong px-3 text-sm font-medium" aria-label={`Disconnect ${g.client.name || "app"}`}>
                Disconnect
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Waiting({ userId }: { userId: string }) {
  const supabase = await createSupabaseServerClient();
  const { data: thread } = await supabase.from("ai_threads").select("id").eq("user_id", userId).eq("source", "agent").maybeSingle();
  if (!thread) return null;
  const { data: drafts } = await supabase
    .from("action_proposals")
    .select("id, preview, expires_at")
    .eq("thread_id", thread.id)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(10);
  if (!drafts?.length) return null;
  return (
    <section className="card flex flex-col gap-3 rounded-3xl p-5" aria-labelledby="agents-waiting">
      <h2 id="agents-waiting" className="font-semibold">
        Drafts waiting for you
      </h2>
      <ul className="flex flex-col gap-2">
        {drafts.map((d) => (
          <li key={d.id as string}>
            <Link href={`/profile/agents/drafts/${d.id}`} className="flex min-h-11 items-center justify-between gap-2 underline">
              {(d.preview as { title: string }).title} <span aria-hidden="true">→</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
