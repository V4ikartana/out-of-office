import Link from "next/link";
import { Suspense } from "react";
import { Banner, Loading, primaryButton } from "@/app/(app)/finance/rent/ui";
import { RulesText } from "@/components/rules-text";
import { PageHeader } from "@/components/shell/page";
import { needsRulesAcceptance } from "@/domain/governance";
import { formatBusinessDate } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { decisions, houseRules } from "@/server/governance";
import { acceptRules } from "../decisions/actions";

export const metadata = { title: "House rules" };

export default function RulesPage({
  searchParams,
}: PageProps<"/household/rules">) {
  return (
    <>
      <PageHeader label={{ plain: "House rules", fun: "Code of conduct" }}>
        <p className="text-muted">
          Agreed by everyone who lives here. They change only when everyone
          agrees again.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Rules searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Rules({
  searchParams,
}: {
  searchParams: PageProps<"/household/rules">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const [rules, residents, all] = await Promise.all([
    houseRules(me.householdId),
    householdResidents(me.householdId),
    decisions(me.householdId),
  ]);
  const current = rules.current;
  const mustAccept = needsRulesAcceptance(
    current?.version ?? null,
    rules.acceptedBy(me.userId),
  );
  const openProposal = all.find(
    (d) =>
      d.kind === "house_rules" &&
      d.status === "open" &&
      new Date(d.expiresAt) > new Date(),
  );
  const active = activeResidents(residents);

  return (
    <>
      {query.accepted ? <Banner>Accepted. Thanks.</Banner> : null}
      {query.error ? (
        <Banner tone="warn">
          That didn&apos;t work. A newer version may have been agreed; reload
          and try again.
        </Banner>
      ) : null}
      {openProposal ? (
        <Link
          href={`/household/decisions/${openProposal.id}`}
          className="block rounded-2xl bg-accent-soft p-4 text-sm"
        >
          A change to the rules is being decided: {openProposal.title}. Open it
          →
        </Link>
      ) : null}

      {current ? (
        <>
          {mustAccept ? (
            <section className="flex flex-col gap-3 rounded-3xl bg-warning-soft p-5">
              <p className="text-sm">
                Version {current.version} was agreed by everyone. Please read it
                and accept it. Nothing is locked meanwhile.
              </p>
              <form action={acceptRules}>
                <input type="hidden" name="version" value={current.version} />
                <button type="submit" className={`${primaryButton} w-full`}>
                  I&apos;ve read and accept version {current.version}
                </button>
              </form>
            </section>
          ) : null}
          <section className="flex flex-col gap-3 card rounded-3xl p-5">
            <p className="text-xs text-muted">
              Version {current.version} · in effect from{" "}
              {formatBusinessDate(current.effectiveFrom)}
              {current.proposalId ? (
                <>
                  {" "}
                  ·{" "}
                  <Link
                    href={`/household/decisions/${current.proposalId}`}
                    className="underline"
                  >
                    how it was agreed
                  </Link>
                </>
              ) : null}
            </p>
            <RulesText body={current.body} />
          </section>
          <section className="flex flex-col gap-1 text-sm">
            <h2 className="font-semibold">
              Accepted version {current.version}
            </h2>
            <ul>
              {active.map((r) => (
                <li key={r.userId}>
                  {r.userId === me.userId ? "You" : r.displayName}:{" "}
                  {rules.acceptedBy(r.userId).includes(`v${current.version}`)
                    ? "accepted"
                    : "not yet"}
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : (
        <p className="rounded-2xl bg-surface-sunken p-4 text-sm">
          No house rules yet. Anyone can propose a first version; there&apos;s a
          starter you can edit.
        </p>
      )}

      {!openProposal ? (
        <Link
          href="/household/rules/propose"
          className="flex h-12 items-center justify-center rounded-xl border border-line-strong font-semibold"
        >
          {current ? "Propose a change" : "Propose house rules"}
        </Link>
      ) : null}

      {rules.versions.length > 1 ? (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer content-center text-muted">
            Earlier versions ({rules.versions.length - 1})
          </summary>
          <div className="mt-2 flex flex-col gap-4">
            {rules.versions.slice(1).map((v) => (
              <details key={v.version} className="rounded-2xl bg-surface p-4">
                <summary className="min-h-11 cursor-pointer content-center">
                  Version {v.version}, from{" "}
                  {formatBusinessDate(v.effectiveFrom)}
                </summary>
                <RulesText body={v.body} />
              </details>
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}
