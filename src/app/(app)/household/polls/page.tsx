import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { pollState } from "@/domain/polls";
import { formatIstDateTime } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { householdPolls, type Poll } from "@/server/household/polls";
import { Loading } from "@/app/(app)/finance/rent/ui";

export const metadata = { title: "Polls" };

export default function PollsPage() {
  if (!flags.polls()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Polls", fun: "Steering Committee" }}>
        <p className="text-muted">
          A quick read of the room. A poll never decides anything that needs everyone&apos;s agreement; that&apos;s what
          proposals are for. Voting is optional.
        </p>
      </PageHeader>
      <Link
        href="/household/polls/new"
        className="flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink"
      >
        Ask the house
      </Link>
      <Suspense fallback={<Loading tall />}>
        <Polls />
      </Suspense>
    </>
  );
}

async function Polls() {
  const me = await requireMember();
  const polls = await householdPolls(me.householdId);
  const now = new Date();
  const open = polls.filter((p) => pollState(p, now) === "open");
  const done = polls.filter((p) => pollState(p, now) !== "open");
  return (
    <>
      {polls.length === 0 ? <EmptyNote emoji="📊" title="No polls yet." joke="No surveys, no pulse checks. Bliss." /> : null}
      <ul className="flex flex-col gap-2">
        {open.map((p) => (
          <Row key={p.id} p={p} line={`Open until ${formatIstDateTime(p.deadline)}${p.votes.some((v) => v.userId === me.userId) ? " · you voted" : ""}`} />
        ))}
      </ul>
      {done.length ? (
        <details className="text-sm" open={open.length === 0}>
          <summary className="min-h-11 cursor-pointer content-center text-muted">Closed ({done.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {done.map((p) => (
              <Row key={p.id} p={p} line={pollState(p, now) === "cancelled" ? "Cancelled" : `Closed ${formatIstDateTime(p.deadline < now.toISOString() ? p.deadline : now.toISOString())}`} />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function Row({ p, line }: { p: Poll; line: string }) {
  return (
    <li>
      <Link href={`/household/polls/${p.id}`} className="flex flex-col gap-1 rounded-2xl bg-surface p-4 active:bg-surface-sunken">
        <span className="font-medium">
          {p.movieIds ? "🎬 " : ""}
          {p.question}
        </span>
        <span className="text-xs text-muted">{line}</span>
      </Link>
    </li>
  );
}
