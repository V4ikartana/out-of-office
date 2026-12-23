import Link from "next/link";
import { Suspense } from "react";
import { AwayForm, BackButton, ChangeBack } from "@/components/away/form";
import { PageHeader } from "@/components/shell/page";
import { awayWords, covers, nextMeal } from "@/domain/away";
import { requireMember } from "@/server/auth";
import { awayPeriods } from "@/server/away";
import { activeResidents, householdResidents } from "@/server/finance/queries";

export const metadata = { title: "I'm away" };

export default function AwayPage({ searchParams }: PageProps<"/household/away">) {
  return (
    <>
      <PageHeader label={{ plain: "I'm away", fun: "Out of office, literally" }}>
        <p className="text-muted">Say it once, and you&apos;re out of every meal until you&apos;re back. Nothing else changes: not the rent, not the splits.</p>
      </PageHeader>
      <Suspense fallback={<div className="h-96 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Everyone searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Everyone({ searchParams }: { searchParams: PageProps<"/household/away">["searchParams"] }) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const now = nextMeal(new Date());
  const [all, everyone] = await Promise.all([awayPeriods(me.householdId), householdResidents(me.householdId)]);
  const mine = all.filter((a) => a.userId === me.userId);
  const names = new Map(activeResidents(everyone).map((r) => [r.userId, r.displayName]));
  const others = all.filter((a) => a.userId !== me.userId && names.has(a.userId));
  return (
    <>
      {query.saved && mine.length ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          Saved. You&apos;re out of those meals, and your flatmates know.
        </p>
      ) : null}
      {mine.map((a) => (
        <section key={`${a.id}-${a.back.date}-${a.back.meal}`} aria-label="Your dates" className="card flex flex-col gap-2 rounded-3xl p-5">
          <p className="text-lg font-semibold">You&apos;re {awayWords(a, now)}.</p>
          <BackButton id={a.id} away={covers(a, now)} />
          <ChangeBack id={a.id} first={a.first} back={a.back} next={now} />
        </section>
      ))}
      {others.length ? (
        <section aria-labelledby="others-away" className="card flex flex-col gap-2 rounded-3xl p-5">
          <h2 id="others-away" className="font-semibold">
            Flatmates
          </h2>
          <ul className="flex flex-col gap-1">
            {others.map((a) => (
              <li key={a.id}>
                {names.get(a.userId)} is {awayWords(a, now)}.
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <h2 className="font-semibold">{mine.length ? "Away another time too?" : "When?"}</h2>
      <AwayForm key={all.map((a) => a.id).join()} id={crypto.randomUUID()} next={now} />
      <p className="text-sm text-muted">
        Want one of those meals after all? Choose &ldquo;I&apos;m in&rdquo; for it on{" "}
        <Link href="/household/meals" className="underline">
          Meals
        </Link>
        . The dates are deleted the day after you&apos;re back, so there&apos;s no record of who was away when.
      </p>
    </>
  );
}
