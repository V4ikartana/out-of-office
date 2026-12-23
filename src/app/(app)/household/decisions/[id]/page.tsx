import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  Banner,
  Loading,
  TallyLine,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/app/(app)/finance/rent/ui";
import { RulesText } from "@/components/rules-text";
import { Stamp } from "@/components/flat/stamp";
import { PageHeader } from "@/components/shell/page";
import { proposalTally } from "@/domain/finance";
import {
  PROPOSAL_KIND_LABELS,
  describeProposal,
  rulesDiff,
} from "@/domain/governance";
import { formatIstDateTime } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { decisions, houseRules, rentAllocationFor } from "@/server/governance";
import { voteOnDecision, withdrawDecision } from "../actions";

export const metadata = { title: "Decision" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERRORS: Record<string, string> = {
  failed: "That didn't work. Nothing changed; please try again.",
  comment:
    "Say briefly what you'd change, so the others can propose something that works.",
  sensitive: "Please don't store ID or card numbers here.",
  notyours: "This proposal doesn't ask for your answer.",
  stale:
    "The proposal changed since you opened it. Look at it again and answer.",
  apply:
    "Everyone agreed, but something changed in the meantime, so it couldn't be applied. Propose again.",
  closed: "This proposal is already closed.",
  notproposer: "Only the person who proposed this can withdraw it.",
};

export default function DecisionPage({
  params,
  searchParams,
}: PageProps<"/household/decisions/[id]">) {
  return (
    <>
      <PageHeader label={{ plain: "Decision", fun: "Agenda item" }} />
      <Suspense fallback={<Loading tall />}>
        <Detail params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Detail({
  params,
  searchParams,
}: {
  params: PageProps<"/household/decisions/[id]">["params"];
  searchParams: PageProps<"/household/decisions/[id]">["searchParams"];
}) {
  const [{ id }, query, me] = await Promise.all([
    params,
    searchParams,
    requireMember(),
  ]);
  if (!UUID.test(id)) notFound();
  const [all, residents, rules] = await Promise.all([
    decisions(me.householdId),
    householdResidents(me.householdId),
    houseRules(me.householdId),
  ]);
  const d = all.find((x) => x.id === id);
  if (!d) notFound();
  const now = new Date();
  const nameOf = (uid: string) =>
    uid === me.userId
      ? "You"
      : (residents.find((r) => r.userId === uid)?.displayName ??
        "A former resident");
  const tally = proposalTally({
    status: d.status,
    required: d.required,
    votes: d.votes,
    expiresAt: d.expiresAt,
    now,
  });
  const mine = d.votes.find((v) => v.userId === me.userId)?.response ?? null;
  const canVote = tally.state === "open" && d.required.includes(me.userId);
  const rentId =
    d.kind === "rent_allocation" ? await rentAllocationFor(d.id) : null;
  const elsewhere =
    d.kind === "rent_allocation" && rentId
      ? {
          href: `/finance/rent/allocations/${rentId}`,
          label: "Review the full rent plan and answer there",
        }
      : d.kind === "staff_terms" && typeof d.payload.provider_id === "string"
        ? {
            href: `/household/staff/${d.payload.provider_id}#pay`,
            label: "Open their staff page",
          }
        : d.kind === "asset_change" && typeof d.payload.asset_id === "string"
          ? {
              href: `/household/assets/${d.payload.asset_id}`,
              label: "Open the asset, with names and shares",
            }
          : d.kind === "membership_exit" && typeof d.payload.exit_case_id === "string"
            ? {
                href: `/household/exit/${d.payload.exit_case_id}`,
                label: "Open the moving-out checklist",
              }
            : d.kind === "recurring_split" || d.kind === "budget_commitment"
              ? {
                  href: d.kind === "recurring_split" ? "/finance/bills" : "/finance/budgets",
                  label: d.kind === "recurring_split" ? "Open recurring bills, with names" : "Open budgets",
                }
              : null;
  const previous =
    d.kind === "house_rules" && d.payload.previous_version != null
      ? rules.versions.find(
          (v) => v.version === Number(d.payload.previous_version),
        )
      : undefined;
  const hidden = (
    <>
      <input type="hidden" name="proposalId" value={d.id} />
      <input type="hidden" name="payloadHash" value={d.payloadHash} />
    </>
  );

  return (
    <>
      {query.proposed ? (
        <Banner>
          Proposed. Your own yes is recorded; it applies once everyone agrees.
        </Banner>
      ) : null}
      {query.voted ? <Banner>Your answer is saved.</Banner> : null}
      {query.withdrawn ? <Banner>Withdrawn. Nothing changes.</Banner> : null}
      {typeof query.error === "string" && ERRORS[query.error] ? (
        <Banner tone="warn">{ERRORS[query.error]}</Banner>
      ) : null}

      <section className="paper relative flex flex-col gap-2 p-5" data-jolt={query.voted && mine ? "" : undefined}>
        {mine ? <Stamp yes={mine === "approve"} fresh={!!query.voted} /> : null}
        <p className="text-xs text-muted">
          {PROPOSAL_KIND_LABELS[d.kind] ?? "Decision"}
        </p>
        <h2 className={`text-xl leading-tight font-bold ${mine ? "pr-24" : ""}`}>{d.title}</h2>
        <p>{describeProposal(d.kind, d.payload)}</p>
        {d.description ? <p className="text-sm">{d.description}</p> : null}
        <p className="text-xs text-muted">
          Proposed by {nameOf(d.createdBy)} · {formatIstDateTime(d.createdAt)} ·
          answer by {formatIstDateTime(d.expiresAt)}
        </p>
        <TallyLine tally={tally} nameOf={nameOf} />
        {tally.state === "open" ? (
          <p className="text-xs text-muted">
            If anyone hasn&apos;t answered by the deadline, it isn&apos;t
            applied.
          </p>
        ) : null}
        {elsewhere ? (
          <Link
            href={elsewhere.href}
            className="min-h-11 content-center text-sm underline"
          >
            {elsewhere.label} →
          </Link>
        ) : null}
      </section>

      {d.kind === "house_rules" && typeof d.payload.body_md === "string" ? (
        <section
          aria-labelledby="changes-title"
          className="flex flex-col gap-3 card rounded-3xl p-5"
        >
          <h2 id="changes-title" className="font-semibold">
            {previous
              ? `Changes from version ${previous.version}`
              : "The proposed rules"}
          </h2>
          {previous ? (
            <ul className="flex flex-col font-mono text-xs">
              {rulesDiff(previous.body, d.payload.body_md)
                .filter((l) => l.kind !== "same" || l.text.startsWith("#"))
                .map((l, i) => (
                  <li
                    key={i}
                    className={
                      l.kind === "added"
                        ? "bg-accent-soft"
                        : l.kind === "removed"
                          ? "bg-warning-soft line-through"
                          : "text-muted"
                    }
                  >
                    <span aria-hidden="true">
                      {l.kind === "added"
                        ? "+ "
                        : l.kind === "removed"
                          ? "− "
                          : "  "}
                    </span>
                    <span className="sr-only">
                      {l.kind === "added"
                        ? "Added: "
                        : l.kind === "removed"
                          ? "Removed: "
                          : ""}
                    </span>
                    {l.text || " "}
                  </li>
                ))}
            </ul>
          ) : null}
          <details open={!previous}>
            <summary className="min-h-11 cursor-pointer content-center text-sm">
              Full text
            </summary>
            <RulesText body={d.payload.body_md} />
          </details>
        </section>
      ) : null}

      {canVote && d.kind !== "rent_allocation" ? (
        <section className="flex flex-col gap-2">
          <form action={voteOnDecision}>
            {hidden}
            <input type="hidden" name="response" value="approve" />
            <button
              type="submit"
              disabled={mine === "approve"}
              className={`${primaryButton} w-full`}
            >
              {mine === "approve" ? "You agreed" : "I agree"}
            </button>
          </form>
          <details>
            <summary className="min-h-11 cursor-pointer content-center text-sm">
              {mine === "reject" ? "You said no" : "I don't agree"}
            </summary>
            <form action={voteOnDecision} className="mt-2 flex flex-col gap-2">
              {hidden}
              <input type="hidden" name="response" value="reject" />
              <input
                name="comment"
                maxLength={500}
                required
                placeholder="What would you change?"
                className={inputClass}
              />
              <p className="text-xs text-muted">
                One &quot;no&quot; closes this proposal. Anyone can then propose
                a new one.
              </p>
              <button type="submit" className={secondaryButton}>
                Say no
              </button>
            </form>
          </details>
        </section>
      ) : null}

      <section
        aria-labelledby="answers-title"
        className="flex flex-col gap-2 card rounded-3xl p-5"
      >
        <h2 id="answers-title" className="font-semibold">
          Answers
        </h2>
        <ul className="flex flex-col gap-2 text-sm">
          {d.required.map((uid) => {
            const v = d.votes.find((x) => x.userId === uid);
            return (
              <li key={uid}>
                <span className="font-medium">{nameOf(uid)}</span>:{" "}
                {v
                  ? v.response === "approve"
                    ? "agreed"
                    : "said no"
                  : tally.state === "open"
                    ? "not answered yet"
                    : "didn't answer"}
                {v ? (
                  <span className="text-muted">
                    {" "}
                    · {formatIstDateTime(v.respondedAt)}
                  </span>
                ) : null}
                {v?.comment ? (
                  <p className="text-muted">“{v.comment}”</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {tally.state === "open" && d.createdBy === me.userId ? (
        <form action={withdrawDecision}>
          <input type="hidden" name="proposalId" value={d.id} />
          <button
            type="submit"
            className="min-h-11 text-sm text-muted underline"
          >
            Withdraw this proposal
          </button>
        </form>
      ) : null}
      <Link
        href="/household/decisions"
        className="min-h-11 content-center text-sm underline"
      >
        ← All decisions
      </Link>
    </>
  );
}
