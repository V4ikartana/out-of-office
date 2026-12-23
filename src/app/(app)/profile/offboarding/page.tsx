import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EXIT_STATUS_LABELS } from "@/domain/exit";
import { addDays, formatBusinessDate, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { exitCases } from "@/server/household/exit";
import { Banner, Loading, inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { giveNotice } from "@/app/(app)/household/exit/actions";

export const metadata = { title: "Moving out" };

const ERRORS: Record<string, string> = {
  moveOut: "Choose a move-out date from today up to 180 days ahead.",
  notes: "Keep notes under 2,000 characters, with no ID numbers.",
  live: "You've already given notice.",
  failed: "That didn't save. Please try again.",
};

export default function OffboardingPage(props: PageProps<"/profile/offboarding">) {
  if (!flags.offboarding()) notFound();
  return (
    <>
      <PageHeader label={{ plain: "Moving out", fun: "Exit Interview (optional)" }}>
        <p className="text-muted">
          Only you can start this. Everyone agrees the date, you settle up together, and your access ends only once
          everything is square.
        </p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <Offboarding searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Offboarding({ searchParams }: { searchParams: PageProps<"/profile/offboarding">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const [cases, residents] = await Promise.all([exitCases(me.householdId), householdResidents(me.householdId)]);
  const live = cases.filter((c) => c.status !== "withdrawn" && c.status !== "closed");
  const mine = live.find((c) => c.leavingMember === me.userId);
  const others = live.filter((c) => c.leavingMember !== me.userId);
  const nameOf = (uid: string) => residents.find((r) => r.userId === uid)?.displayName ?? "A resident";
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const today = istToday(new Date());
  return (
    <>
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {others.map((c) => (
        <Link key={c.id} href={`/household/exit/${c.id}`} className="block card rounded-3xl p-5">
          <p className="font-semibold">{nameOf(c.leavingMember)} is moving out</p>
          <p className="text-sm text-muted">
            {EXIT_STATUS_LABELS[c.status]} · {formatBusinessDate(c.moveOut)} →
          </p>
        </Link>
      ))}
      {mine ? (
        <Link href={`/household/exit/${mine.id}`} className="block rounded-3xl bg-accent-soft p-5">
          <p className="font-semibold">You&apos;re moving out on {formatBusinessDate(mine.moveOut)}</p>
          <p className="text-sm">{EXIT_STATUS_LABELS[mine.status]} →</p>
        </Link>
      ) : (
        <details className="card rounded-3xl p-4">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">Give notice</summary>
          <form action={giveNotice} className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-muted">
              This asks everyone to agree your move-out date. You can withdraw it until settling starts.
            </p>
            <label className="flex flex-col gap-1 text-sm">
              Move-out date
              <input type="date" name="moveOut" required min={today} max={addDays(today, 180)} defaultValue={addDays(today, 30)} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Notes for everyone (optional)
              <textarea name="notes" rows={3} maxLength={2000} className={inputClass} />
            </label>
            <button className={primaryButton}>Give notice</button>
          </form>
        </details>
      )}
    </>
  );
}
