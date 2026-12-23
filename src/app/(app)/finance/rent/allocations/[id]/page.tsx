import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  formatPaise,
  paymentModeLabel,
  proposalTally,
  rentMethodLabel,
} from "@/domain/finance";
import {
  formatBusinessDate,
  formatIstDateTime,
  formatMonth,
} from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import {
  householdRooms,
  refreshRent,
  rentAllocations,
} from "@/server/finance/rent";
import { Banner, Loading, SharesTable, TallyLine } from "../../ui";
import { VoteForm, WithdrawForm } from "./vote-forms";

export const metadata = { title: "Rent proposal" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function RentAllocationPage({
  params,
  searchParams,
}: PageProps<"/finance/rent/allocations/[id]">) {
  return (
    <>
      <PageHeader label={{ plain: "Rent plan", fun: "Pending sign-off" }} />
      <Suspense fallback={<Loading tall />}>
        <Allocation params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const STATUS_COPY = {
  proposed: "Waiting for answers",
  active: "Current plan",
  superseded: "Replaced by a later plan",
  rejected: "Didn't go ahead",
} as const;

async function Allocation({
  params,
  searchParams,
}: {
  params: PageProps<"/finance/rent/allocations/[id]">["params"];
  searchParams: PageProps<"/finance/rent/allocations/[id]">["searchParams"];
}) {
  const [{ id }, query, me] = await Promise.all([
    params,
    searchParams,
    requireMember(),
  ]);
  if (!UUID.test(id)) notFound();
  await refreshRent(me.householdId);
  const [residents, rooms, allocations] = await Promise.all([
    householdResidents(me.householdId),
    householdRooms(me.householdId),
    rentAllocations(me.householdId),
  ]);
  const a = allocations.find((x) => x.id === id);
  if (!a) notFound();
  const now = new Date();
  const nameOf = (uid: string) =>
    residents.find((r) => r.userId === uid)?.displayName ?? "Former resident";
  const roomName = (rid: string) =>
    rooms.find((r) => r.id === rid)?.name ?? "Archived room";
  const tally = proposalTally({
    status: a.proposal.status,
    required: a.proposal.required,
    votes: a.proposal.votes,
    expiresAt: a.proposal.expiresAt,
    now,
  });
  const myVote = a.proposal.votes.find((v) => v.userId === me.userId);
  const canVote =
    a.status === "proposed" &&
    tally.state === "open" &&
    a.proposal.required.includes(me.userId);

  return (
    <>
      {query.proposed ? (
        <Banner>
          Proposed. Your own yes is recorded; the others will see it on the Rent
          screen.
        </Banner>
      ) : null}
      {query.voted === "approved" ? (
        <Banner>Everyone agreed. This rent plan is now active.</Banner>
      ) : null}
      {query.voted === "open" ? <Banner>Answer saved.</Banner> : null}
      {query.voted === "rejected" ? (
        <Banner tone="warn">
          You said no, so this proposal is closed. Nothing changed.
        </Banner>
      ) : null}
      {query.voted === "expired" ? (
        <Banner tone="warn">
          The deadline had passed, so this proposal expired. Nothing changed.
        </Banner>
      ) : null}
      {query.withdrawn ? <Banner>Withdrawn. Nothing changed.</Banner> : null}

      <section
        className="card rounded-3xl p-5"
        aria-labelledby="summary-title"
      >
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">
          {STATUS_COPY[a.status]}
        </p>
        <h2 id="summary-title" className="text-xl font-semibold">
          {a.title}
        </h2>
        <p className="text-2xl font-semibold tabular-nums">
          {formatPaise(a.totalPaise)} a month
        </p>
        <ul className="mt-2 space-y-1 text-sm">
          <li>
            From {formatMonth(a.effectiveFrom)}
            {a.effectiveTo ? ` to ${formatBusinessDate(a.effectiveTo)}` : ""},
            due on day {a.dueDay}
          </li>
          <li>{rentMethodLabel(a.method)}</li>
          <li>
            {paymentModeLabel(a.paymentMode)}
            {a.landlordPayerId ? `: ${nameOf(a.landlordPayerId)}` : ""}
          </li>
          <li className="text-muted">
            Proposed by {nameOf(a.createdBy)} on{" "}
            {formatIstDateTime(a.createdAt)} IST
          </li>
        </ul>
        {a.note ? (
          <p className="mt-3 rounded-2xl bg-surface-sunken p-3 text-sm">
            {a.note}
          </p>
        ) : null}
        <div className="mt-4">
          <SharesTable
            lines={a.lines}
            nameOf={nameOf}
            roomName={roomName}
            meId={me.userId}
            caption="Proposed rent shares"
          />
        </div>
      </section>

      <section
        className="card rounded-3xl p-5"
        aria-labelledby="votes-title"
      >
        <h2 id="votes-title" className="font-semibold">
          Answers
        </h2>
        <TallyLine tally={tally} nameOf={nameOf} />
        {tally.state === "open" ? (
          <p className="text-xs text-muted">
            Closes {formatIstDateTime(a.proposal.expiresAt)} IST. No answer by
            then counts as no.
          </p>
        ) : null}
        <ul className="mt-3 flex flex-col gap-2">
          {a.proposal.required.map((uid) => {
            const v = a.proposal.votes.find((x) => x.userId === uid);
            return (
              <li key={uid} className="border-t border-line pt-2 text-sm">
                <span className="font-medium">{nameOf(uid)}</span>:{" "}
                {v?.response === "approve"
                  ? "agreed"
                  : v?.response === "reject"
                    ? "doesn't agree"
                    : "no answer yet"}
                {v ? (
                  <span className="text-muted">
                    {" "}
                    · {formatIstDateTime(v.respondedAt)}
                  </span>
                ) : null}
                {v?.comment ? (
                  <p className="text-muted">&ldquo;{v.comment}&rdquo;</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {canVote ? (
        <VoteForm
          allocationId={a.id}
          payloadHash={a.proposal.payloadHash}
          current={
            myVote?.response === "approve" || myVote?.response === "reject"
              ? myVote.response
              : null
          }
        />
      ) : null}
      {a.status === "proposed" &&
      tally.state === "open" &&
      a.createdBy === me.userId ? (
        <WithdrawForm allocationId={a.id} />
      ) : null}

      <Link
        href="/finance/rent"
        className="flex min-h-11 items-center justify-center text-sm text-muted underline"
      >
        Back to rent
      </Link>
    </>
  );
}
