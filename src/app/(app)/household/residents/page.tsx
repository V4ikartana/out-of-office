import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { formatBusinessDate, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { decisions } from "@/server/governance";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { Banner, Loading, inputClass, primaryButton } from "@/app/(app)/finance/rent/ui";
import { proposeNewMember } from "./actions";
import { InviteLink } from "./invite-link";

export const metadata = { title: "Residents" };

const ERRORS: Record<string, string> = {
  email: "That doesn't look like an email address.",
  note: "Keep the note under 280 characters, with no ID numbers.",
  resident: "That person already lives here.",
  waiting: "That person is already waiting for everyone's answer.",
  forming: "The household is still being set up.",
  failed: "That didn't work. Please try again.",
};

const STATUS: Record<string, string> = { active: "Lives here", departing: "Moving out", left: "Moved out" };

export default function ResidentsPage(props: PageProps<"/household/residents">) {
  return (
    <>
      <PageHeader label={{ plain: "Residents" }}>
        <p className="text-muted">Everyone has the same say, including on who moves in.</p>
      </PageHeader>
      <Suspense fallback={<Loading tall />}>
        <ResidentsView searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function ResidentsView({ searchParams }: { searchParams: PageProps<"/household/residents">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const supabase = await createSupabaseServerClient();
  const [residents, all, invites] = await Promise.all([
    householdResidents(me.householdId),
    decisions(me.householdId),
    supabase.from("invitations").select("proposal_id, status, expires_at").eq("household_id", me.householdId).not("proposal_id", "is", null),
  ]);
  if (invites.error) throw new Error(`Could not load invitations: ${invites.error.message}`);
  const newcomers = all.filter((d) => d.kind === "membership_add" && (d.status === "open" || d.status === "approved"));
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  return (
    <>
      {error ? <Banner tone="warn">{error}</Banner> : null}
      <ul className="flex flex-col gap-2 card rounded-3xl p-4">
        {residents.map((r) => (
          <li key={r.userId} className="flex justify-between text-sm">
            <span>{r.userId === me.userId ? `${r.displayName} (you)` : r.displayName}</span>
            <span className="text-muted">{STATUS[r.status]}</span>
          </li>
        ))}
      </ul>

      {newcomers.length ? (
        <section aria-labelledby="new-title" className="flex flex-col gap-3 card rounded-3xl p-4">
          <h2 id="new-title" className="font-semibold">
            Moving in
          </h2>
          {newcomers.map((d) => {
            const email = String(d.payload.email ?? "");
            const mine = (invites.data ?? []).filter((i) => i.proposal_id === d.id);
            const joined = mine.some((i) => i.status === "accepted");
            const live = mine.find((i) => i.status === "pending" && new Date(i.expires_at as string) > new Date());
            return (
              <div key={d.id} className="flex flex-col gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
                <p className="text-sm font-semibold">{email}</p>
                {d.status === "open" ? (
                  <Link href={`/household/decisions/${d.id}`} className="text-sm underline">
                    Waiting for everyone&apos;s answer →
                  </Link>
                ) : joined ? (
                  <p className="text-sm text-muted">Joined.</p>
                ) : (
                  <>
                    <p className="text-sm text-muted">
                      Everyone approved.{" "}
                      {live ? `A link was created; it works until ${formatBusinessDate(istToday(new Date(live.expires_at as string)))}.` : "Create a link and send it to them yourself."}
                    </p>
                    <InviteLink proposalId={d.id} hasLink={Boolean(live)} />
                  </>
                )}
              </div>
            );
          })}
        </section>
      ) : null}

      <details className="card rounded-3xl p-4">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">Propose someone new</summary>
        <form action={proposeNewMember} className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Their email
            <input name="email" type="email" required maxLength={254} autoComplete="off" className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Note (optional)
            <input name="note" maxLength={280} placeholder="For example: taking over the small room" className={inputClass} />
          </label>
          <button className={primaryButton}>Ask everyone</button>
          <p className="text-xs text-muted">
            Everyone living here has to approve. Then anyone can create an invite link to send them. The app doesn&apos;t send emails.
            Agree the rent plan separately.
          </p>
        </form>
      </details>
    </>
  );
}
