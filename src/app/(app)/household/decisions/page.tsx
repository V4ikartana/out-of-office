import Link from "next/link";
import { Suspense } from "react";
import { Loading } from "@/app/(app)/finance/rent/ui";
import { PageHeader } from "@/components/shell/page";
import { PROPOSAL_STATE_LABELS, proposalTally } from "@/domain/finance";
import {
  PROPOSAL_KIND_LABELS,
  describeProposal,
  votesWaitingOn,
} from "@/domain/governance";
import { formatIstDateTime } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { decisions, type Decision } from "@/server/governance";

export const metadata = { title: "Decisions" };

export default function DecisionsPage() {
  return (
    <>
      <PageHeader label={{ plain: "Decisions", fun: "Steering committee" }}>
        <p className="text-muted">
          Changes to rent, pay, house rules and other shared commitments need a
          yes from everyone affected. Silence isn&apos;t a yes.
        </p>
      </PageHeader>
      <Link
        href="/household/rules"
        className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium"
      >
        House rules <span aria-hidden="true">→</span>
      </Link>
      <Suspense fallback={<Loading tall />}>
        <List />
      </Suspense>
    </>
  );
}

async function List() {
  const me = await requireMember();
  const [all, residents] = await Promise.all([
    decisions(me.householdId),
    householdResidents(me.householdId),
  ]);
  const now = new Date();
  const nameOf = (id: string) =>
    id === me.userId
      ? "you"
      : (residents.find((r) => r.userId === id)?.displayName ??
        "a former resident");
  const waiting = votesWaitingOn(me.userId, all, now);
  const waitingIds = new Set(waiting.map((d) => d.id));
  const open = all.filter(
    (d) => !waitingIds.has(d.id) && tallyOf(d, now).state === "open",
  );
  const decided = all.filter((d) => tallyOf(d, now).state !== "open");

  return (
    <>
      <Section
        title="Waiting for your answer"
        empty="Nothing needs your answer."
        items={waiting}
        nameOf={nameOf}
        now={now}
        highlight
      />
      <Section
        title="Open"
        empty="No other open proposals."
        items={open}
        nameOf={nameOf}
        now={now}
      />
      {decided.length ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">
            Decided ({decided.length})
          </summary>
          <div className="mt-2">
            <Section
              title=""
              empty=""
              items={decided}
              nameOf={nameOf}
              now={now}
            />
          </div>
        </details>
      ) : null}
    </>
  );
}

function tallyOf(d: Decision, now: Date) {
  return proposalTally({
    status: d.status,
    required: d.required,
    votes: d.votes,
    expiresAt: d.expiresAt,
    now,
  });
}

function Section({
  title,
  empty,
  items,
  nameOf,
  now,
  highlight = false,
}: {
  title: string;
  empty: string;
  items: Decision[];
  nameOf: (id: string) => string;
  now: Date;
  highlight?: boolean;
}) {
  return (
    <section className="flex flex-col gap-2">
      {title ? <h2 className="font-semibold">{title}</h2> : null}
      {items.length === 0 && empty ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {items.map((d) => {
          const t = tallyOf(d, now);
          return (
            <li key={d.id}>
              <Link
                href={`/household/decisions/${d.id}`}
                className={`flex flex-col gap-1 rounded-2xl p-4 active:bg-surface-sunken ${highlight ? "bg-accent-soft" : "bg-surface"}`}
              >
                <span className="text-xs text-muted">
                  {PROPOSAL_KIND_LABELS[d.kind] ?? "Decision"}
                </span>
                <span className="font-medium">{d.title}</span>
                <span className="text-sm">
                  {describeProposal(d.kind, d.payload)}
                </span>
                <span className="text-xs text-muted">
                  {PROPOSAL_STATE_LABELS[t.state]}
                  {t.state === "open"
                    ? ` · ${t.approvals} of ${t.required} agreed · answer by ${formatIstDateTime(d.expiresAt)}`
                    : ""}{" "}
                  · proposed by {nameOf(d.createdBy)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
