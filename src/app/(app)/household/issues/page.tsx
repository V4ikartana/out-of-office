import Link from "next/link";
import { EmptyNote } from "@/components/fun/bits";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { categoryLabel, effectiveStatus, severityLabel, statusLabel } from "@/domain/repairs";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { repairIssues, type Issue } from "@/server/household/repairs";
import { Loading } from "@/app/(app)/finance/rent/ui";

export const metadata = { title: "Repairs" };

export default function IssuesPage() {
  if (!flags.maintenance()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Repairs", fun: "Production incidents" }}>
        <p className="text-muted">Anyone can report, volunteer or mark something fixed.</p>
      </PageHeader>
      <div className="grid grid-cols-2 gap-2">
        <Link
          href="/household/issues/new"
          className="flex h-12 items-center justify-center rounded-xl bg-accent font-semibold text-accent-ink"
        >
          Report a repair
        </Link>
        <Link
          href="/household/emergency"
          className="flex h-12 items-center justify-center rounded-xl border border-line-strong font-semibold"
        >
          Emergency numbers
        </Link>
      </div>
      <Suspense fallback={<Loading tall />}>
        <Issues />
      </Suspense>
    </>
  );
}

const ORDER = { urgent: 0, high: 1, medium: 2, low: 3 } as const;

async function Issues() {
  const me = await requireMember();
  const now = new Date();
  const all = (await repairIssues(me.householdId)).map((i) => ({ i, s: effectiveStatus(i, now) }));
  const active = all
    .filter((x) => x.s === "open" || x.s === "in_progress")
    .sort((a, b) => ORDER[a.i.severity] - ORDER[b.i.severity] || b.i.createdAt.localeCompare(a.i.createdAt));
  const done = all.filter((x) => x.s !== "open" && x.s !== "in_progress");
  return (
    <>
      <section aria-labelledby="open-title" className="flex flex-col gap-2">
        <h2 id="open-title" className="font-semibold">
          Open
        </h2>
        {active.length === 0 ? <EmptyNote emoji="🛠️" title="Nothing broken." joke="Zero open incidents. Enjoy it while it lasts." /> : null}
        <ul className="flex flex-col gap-2">
          {active.map(({ i, s }) => (
            <Row key={i.id} issue={i} status={s} mine={i.volunteerId === me.userId} />
          ))}
        </ul>
      </section>
      {done.length ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">Fixed and closed ({done.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {done.map(({ i, s }) => (
              <Row key={i.id} issue={i} status={s} mine={false} />
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function Row({ issue, status, mine }: { issue: Issue; status: string; mine: boolean }) {
  const urgent = issue.severity === "urgent" && (status === "open" || status === "in_progress");
  return (
    <li>
      <Link
        href={`/household/issues/${issue.id}`}
        className={`flex flex-col gap-1 rounded-2xl p-4 active:bg-surface-sunken ${urgent ? "border-2 border-danger bg-surface" : "bg-surface"}`}
      >
        <span className="font-medium">{issue.title}</span>
        <span className="text-xs text-muted">
          {severityLabel(issue.severity)} · {categoryLabel(issue.category)} · {statusLabel(status)}
          {mine ? " · you're on it" : issue.volunteerId ? " · someone's on it" : ""}
        </span>
      </Link>
    </li>
  );
}
