import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { PageHeader } from "@/components/shell/page";
import { Banner, primaryButton } from "@/app/(app)/finance/rent/ui";
import { formatIstDateTime } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { agentDraft } from "@/server/mcp/drafts";
import { cancelAgentDraft, confirmAgentDraft } from "./actions";

export const metadata = { title: "AI agent draft" };

/** One draft an AI agent made for this resident, to confirm or cancel (D-081). RLS shows only their own. */
export default function AgentDraftPage(props: PageProps<"/profile/agents/drafts/[id]">) {
  return (
    <>
      <PageHeader label={{ plain: "Draft from your AI agent" }} />
      <Suspense fallback={<div className="h-40 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Draft params={props.params} searchParams={props.searchParams} />
      </Suspense>
      <Link href="/profile/agents" className="min-h-11 content-center text-sm underline">
        Back to AI agents
      </Link>
    </>
  );
}

const STATUS: Record<string, string> = {
  pending: "Waiting for you",
  executed: "Done",
  cancelled: "Cancelled",
  expired: "Expired",
  failed: "Couldn't be done",
};

async function Draft({
  params,
  searchParams,
}: {
  params: PageProps<"/profile/agents/drafts/[id]">["params"];
  searchParams: PageProps<"/profile/agents/drafts/[id]">["searchParams"];
}) {
  const [me, { id }, sp] = await Promise.all([requireMember(), params, searchParams]);
  const notFound = <Banner tone="warn">That draft wasn&apos;t found. It may belong to someone else, or the link is wrong.</Banner>;
  if (!z.uuid().safeParse(id).success) return notFound;
  const d = await agentDraft(me, id);
  if (!d) return notFound;
  const { preview, status } = d;
  return (
    <>
      {sp.done ? <Banner>Done. OOO made the change.</Banner> : null}
      {sp.cancelled ? <Banner>Cancelled. Nothing changed.</Banner> : null}
      {sp.error === "expired" ? <Banner tone="warn">This draft expired. Nothing changed.</Banner> : null}
      {sp.error === "failed" ? <Banner tone="warn">OOO couldn&apos;t make the change. Nothing changed.</Banner> : null}
      {sp.error === "draft" ? <Banner tone="warn">This draft can&apos;t run now. Nothing changed.</Banner> : null}
      <article className="flex flex-col gap-2 rounded-3xl border border-line-strong bg-surface p-4" aria-label={`Draft: ${preview.title}`}>
        <p className="text-xs text-muted">Draft · {STATUS[status] ?? status}</p>
        <h2 className="font-semibold">{preview.title}</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {preview.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
        {preview.notifies.length ? <p className="text-sm">Will notify: {preview.notifies.join(", ")}</p> : null}
        {status === "failed" && d.error ? <p className="text-xs text-muted">{d.error}</p> : null}
        {d.token ? (
          <>
            <form action={confirmAgentDraft}>
              <input type="hidden" name="proposalId" value={d.id} />
              <input type="hidden" name="token" value={d.token} />
              <button className={primaryButton + " w-full"}>Confirm</button>
            </form>
            <form action={cancelAgentDraft}>
              <input type="hidden" name="proposalId" value={d.id} />
              <button className="min-h-11 text-sm text-muted underline">Cancel</button>
            </form>
            <p className="text-xs text-muted">Can be confirmed until {formatIstDateTime(d.expiresAt)}.</p>
          </>
        ) : null}
      </article>
      <p className="text-xs text-muted">Your AI app drafted this. Check it before you confirm: it runs exactly as shown.</p>
    </>
  );
}
