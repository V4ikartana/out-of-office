import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { EXIT_ITEMS, EXIT_STATUS_LABELS, canClose, settlementBlockers } from "@/domain/exit";
import { addDays, formatBusinessDate, istToday } from "@/lib/dates";
import { flags } from "@/lib/flags";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents, type Resident } from "@/server/finance/queries";
import { depositSummary, formatPaise } from "@/domain/finance";
import { depositEntries } from "@/server/finance/bills";
import { exitCases, exitCheck } from "@/server/household/exit";
import { Banner, Loading, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { exitStep, proposeExitDeposit, proposeNewDate, tickItem } from "../actions";

export const metadata = { title: "Moving out" };

const ERRORS: Record<string, string> = {
  moveOut: "Choose a move-out date from today up to 180 days ahead.",
  waiting: "A date is already waiting for everyone's agreement.",
  balance: "Their balance isn't zero yet. Record the payments first.",
  items: "Tick every checklist item first (add a note if one doesn't apply).",
  assets: "They still part-own shared things. Agree what happens to them on the assets page.",
  rent: "The current rent plan still includes them. Agree a new plan first.",
  early: "Others can close this from the move-out date.",
  deposit_deductions: "A deduction can't be more than what that person has in the deposit.",
  deposit_refund: "The refund plus their own deduction must equal everything they have in.",
  deposit_note: "Say what the landlord deducted for (no ID numbers).",
  deposit_waiting: "A deposit plan is already waiting for everyone's agreement.",
  failed: "That didn't work. Please try again.",
};

export default function ExitPage(props: PageProps<"/household/exit/[id]">) {
  if (!flags.offboarding()) notFound();
  return (
    <>
      <Link href="/profile/offboarding" className="min-h-11 content-center text-sm text-muted">
        ← Moving out
      </Link>
      <Suspense fallback={<Loading tall />}>
        <ExitView params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function ExitView({
  params,
  searchParams,
}: {
  params: PageProps<"/household/exit/[id]">["params"];
  searchParams: PageProps<"/household/exit/[id]">["searchParams"];
}) {
  const me = await requireMember();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [cases, residents] = await Promise.all([exitCases(me.householdId), householdResidents(me.householdId)]);
  const c = cases.find((x) => x.id === id);
  if (!c) notFound();
  const isLeaver = c.leavingMember === me.userId;
  const who = isLeaver ? "You" : (residents.find((r) => r.userId === c.leavingMember)?.displayName ?? "A resident");
  const today = istToday(new Date());
  const open = c.status === "agreed" || c.status === "settling";
  const check = c.status === "settling" || c.status === "settled" ? await exitCheck(c.id) : null;
  const held = new Map(depositSummary(await depositEntries(me.householdId)).map((s) => [s.memberId, s.heldPaise]));
  const blockers = check
    ? settlementBlockers({
        balancePaise: check.balancePaise,
        itemsDone: c.items.filter((i) => i.done).map((i) => i.item),
        assetsOwned: check.assetsOwned,
        onRentPlan: check.onRentPlan,
        depositHeldPaise: held.get(c.leavingMember) ?? 0,
      })
    : [];
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  return (
    <>
      <PageHeader label={{ plain: `${who} ${isLeaver ? "are" : "is"} moving out` }}>
        <p className="text-muted">
          {EXIT_STATUS_LABELS[c.status]} · {formatBusinessDate(c.moveOut)} · notice given {formatBusinessDate(c.noticeGivenOn)}
        </p>
      </PageHeader>
      {sp.notice ? <Banner>Notice given. Everyone has been asked to agree the date.</Banner> : null}
      {sp.proposed ? <Banner>New date proposed.</Banner> : null}
      {sp.settle ? <Banner>Settled. The move-out can now be closed.</Banner> : null}
      {sp.closed ? <Banner>Closed. They no longer have access to the household.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {c.notes ? <p className="rounded-2xl bg-surface p-4 text-sm">{c.notes}</p> : null}

      {c.proposalId ? (
        <Link href={`/household/decisions/${c.proposalId}`} className="block rounded-3xl bg-accent-soft p-5">
          <p className="font-semibold">The move-out date needs everyone&apos;s answer</p>
          <p className="text-sm">Open the proposal →</p>
        </Link>
      ) : null}

      {isLeaver && (c.status === "notice_given" || c.status === "agreed") && !c.proposalId ? (
        <details className="card rounded-3xl p-4">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">Propose a different date</summary>
          <form action={proposeNewDate} className="mt-3 flex flex-col gap-3">
            <input type="hidden" name="caseId" value={c.id} />
            <input type="date" name="moveOut" required min={today} max={addDays(today, 180)} defaultValue={c.moveOut} className={inputClass} aria-label="New move-out date" />
            <button className={secondaryButton}>Propose</button>
          </form>
        </details>
      ) : null}

      {open || c.status === "settled" ? (
        <section id="checklist" className="flex flex-col gap-2 card rounded-3xl p-4">
          <h2 className="font-semibold">Shared checklist</h2>
          <p className="text-xs text-muted">Anyone can tick these. If one doesn&apos;t apply, tick it with a note.</p>
          <ul className="flex flex-col gap-3">
            {EXIT_ITEMS.map((i) => {
              const row = c.items.find((x) => x.item === i.item);
              return (
                <li key={i.item}>
                  <form action={tickItem} className="flex flex-col gap-1">
                    <input type="hidden" name="caseId" value={c.id} />
                    <input type="hidden" name="item" value={i.item} />
                    <input type="hidden" name="done" value={row?.done ? "0" : "1"} />
                    <span className="text-sm">
                      {row?.done ? "✓ " : ""}
                      {i.label}
                    </span>
                    {open ? (
                      <span className="flex gap-2">
                        <input name="note" maxLength={280} defaultValue={row?.note ?? ""} placeholder="Note (optional)" className={`${inputClass} flex-1`} aria-label={`Note for ${i.label}`} />
                        <button className={secondaryButton}>{row?.done ? "Untick" : "Tick"}</button>
                      </span>
                    ) : row?.note ? (
                      <span className="text-xs text-muted">{row.note}</span>
                    ) : null}
                  </form>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted">
            Bills that span the move-out date: add them as an expense with a fixed split by days. Selling or keeping
            shared things happens on the{" "}
            <Link href="/household/assets" className="underline">
              assets page
            </Link>
            . A new flatmate is proposed on{" "}
            <Link href="/household/residents" className="underline">
              Residents
            </Link>
            .
          </p>
        </section>
      ) : null}

      {open || c.depositSettledAt ? (
        <DepositSection
          caseId={c.id}
          leaverId={c.leavingMember}
          who={who}
          held={held}
          residents={activeResidents(residents)}
          proposalId={c.depositProposalId}
          settled={Boolean(c.depositSettledAt)}
          canPropose={open}
          banner={sp.deposit === "proposed"}
        />
      ) : null}

      {c.status === "settling" ? (
        <section className="flex flex-col gap-2 card rounded-3xl p-4">
          <h2 className="font-semibold">Final settlement</h2>
          {blockers.length ? (
            <ul className="list-disc pl-5 text-sm">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm">Everything is square.</p>
          )}
          <Step caseId={c.id} step="settle" label="Mark as settled" primary />
        </section>
      ) : null}

      {c.status === "agreed" ? <Step caseId={c.id} step="settling" label="Start settling up" primary /> : null}

      {c.status === "settled" ? (
        canClose({ status: c.status, moveOut: c.moveOut, today, isLeaver }) ? (
          <section className="flex flex-col gap-2 rounded-3xl bg-warning-soft p-4 text-sm">
            <h2 className="font-semibold">Close and end access</h2>
            <p>
              {isLeaver ? "You" : who} will no longer see the household. Their private files, Intern chats, food
              preferences and notifications here are deleted. Shared records, money history and the audit trail stay.
              {isLeaver ? (
                <>
                  {" "}
                  Download your{" "}
                  <a href="/api/finance/export" className="underline">
                    money history
                  </a>{" "}
                  first if you want a copy.
                </>
              ) : null}
            </p>
            <Step caseId={c.id} step="close" label="Close" primary />
          </section>
        ) : (
          <p className="text-sm text-muted">Others can close this from {formatBusinessDate(c.moveOut)}.</p>
        )
      ) : null}

      {isLeaver && (c.status === "notice_given" || c.status === "agreed") ? <Step caseId={c.id} step="withdraw" label="Withdraw my notice" /> : null}
    </>
  );
}

function Step({ caseId, step, label, primary }: { caseId: string; step: string; label: string; primary?: boolean }) {
  return (
    <form action={exitStep}>
      <input type="hidden" name="caseId" value={caseId} />
      <input type="hidden" name="step" value={step} />
      <button className={`${primary ? primaryButton : secondaryButton} w-full`}>{label}</button>
    </form>
  );
}

/**
 * Deposit at move-out (D-044): each person's share of the landlord's deductions is spelled out, the rest of
 * the leaver's deposit comes back to them, and everyone approves before anything is recorded.
 */
function DepositSection(p: {
  caseId: string;
  leaverId: string;
  who: string;
  held: Map<string, number>;
  residents: Resident[];
  proposalId: string | null;
  settled: boolean;
  canPropose: boolean;
  banner: boolean;
}) {
  const leaverHeld = p.held.get(p.leaverId) ?? 0;
  const name = (uid: string) => (uid === p.leaverId ? p.who : (p.residents.find((r) => r.userId === uid)?.displayName ?? "Resident"));
  return (
    <section id="deposit" className="flex flex-col gap-3 card rounded-3xl p-4">
      <h2 className="font-semibold">Deposit</h2>
      {p.banner ? <Banner>Deposit plan proposed. Everyone living here has been asked to approve it.</Banner> : null}
      {p.settled ? (
        <p className="text-sm">
          Settled: the agreed deductions and refund are on the{" "}
          <Link href="/finance/deposits" className="underline">
            deposit ledger
          </Link>
          .
        </p>
      ) : leaverHeld <= 0 ? (
        <p className="text-sm text-muted">
          No deposit recorded for {p.who === "You" ? "you" : p.who}, so there&apos;s nothing to settle here. If one was paid, record it on the{" "}
          <Link href="/finance/deposits" className="underline">
            deposit ledger
          </Link>{" "}
          first.
        </p>
      ) : p.proposalId ? (
        <Link href={`/household/decisions/${p.proposalId}`} className="block rounded-2xl bg-accent-soft p-4 text-sm">
          <span className="font-semibold">A deposit plan needs everyone&apos;s answer.</span> Open the proposal →
        </Link>
      ) : p.canPropose ? (
        <form action={proposeExitDeposit} className="flex flex-col gap-3">
          <input type="hidden" name="caseId" value={p.caseId} />
          <p className="text-sm text-muted">
            {p.who === "You" ? "You have" : `${p.who} has`} {formatPaise(leaverHeld)} with the landlord. Enter what the landlord kept
            from each person (leave blank for nothing), then the refund. Nothing is split equally unless you enter it that way.
          </p>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">Deducted by the landlord</legend>
            {p.residents.map((r) => (
              <label key={r.userId} className="grid grid-cols-[1fr_8rem] items-center gap-2 text-sm">
                <span>
                  {name(r.userId)} <span className="text-muted">(has {formatPaise(p.held.get(r.userId) ?? 0)})</span>
                </span>
                <input name={`deduction:${r.userId}`} inputMode="decimal" maxLength={15} placeholder="₹0" className={inputClass} />
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            Refund to {p.who === "You" ? "you" : p.who}
            <input name="refund" inputMode="decimal" required maxLength={15} defaultValue={String(leaverHeld / 100)} className={inputClass} />
            <span className="text-xs text-muted">The refund plus their own deduction must equal {formatPaise(leaverHeld)}.</span>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            What was deducted for (needed if anything was)
            <input name="note" maxLength={280} placeholder="For example: repainting the bedroom" className={inputClass} />
          </label>
          <button className={primaryButton}>Propose to everyone</button>
        </form>
      ) : null}
    </section>
  );
}
