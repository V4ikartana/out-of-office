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
import { ShareButton } from "@/components/share-button";
import { PageHeader } from "@/components/shell/page";
import { formatPaise, paiseToInput, proposalTally } from "@/domain/finance";
import {
  ABSENCE_REASONS,
  PAY_CYCLES,
  WEEKDAYS,
  absenceShareText,
  absenceText,
  payPeriod,
  periodLabel,
  roleLabel,
} from "@/domain/staff";
import { addDays, formatIstDateTime, istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { staffData } from "@/server/household/staff";
import {
  addSlot,
  cancelAbsence,
  deleteSlot,
  proposeTerms,
  reportAbsence,
  setStatus,
  toggleDone,
  voteTerms,
} from "../actions";
import { PayForm } from "../pay-form";
import { ProviderForm } from "../provider-form";

export const metadata = { title: "Staff" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERRORS: Record<string, string> = {
  failed: "That didn't work. Nothing changed; please try again.",
  slot: "Check the day and times: the end has to be after the start, and tasks can't include ID numbers.",
  absence:
    "Check the dates: up to 31 days, from the last 30 days up to a year ahead. No ID numbers in the note.",
  terms:
    "Enter a salary between ₹1 and ₹1,00,000 and choose how often they're paid.",
  open: "There's already an open pay proposal for them. Answer or withdraw that one first.",
  same: "That's already their agreed pay.",
  comment:
    "Say briefly what you'd change, so the others can propose something that works.",
  sensitive: "Please don't store ID or card numbers here.",
  stale:
    "The proposal changed since you opened it. Look at it again and answer.",
  apply:
    "Everyone agreed, but their pay changed in the meantime or they've left. Propose again.",
};

export default function ProviderPage({
  params,
  searchParams,
}: PageProps<"/household/staff/[id]">) {
  return (
    <>
      <PageHeader label={{ plain: "Staff", fun: "Managed services" }} />
      <Suspense fallback={<Loading tall />}>
        <Provider params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Provider({
  params,
  searchParams,
}: {
  params: PageProps<"/household/staff/[id]">["params"];
  searchParams: PageProps<"/household/staff/[id]">["searchParams"];
}) {
  const [{ id }, query, me] = await Promise.all([
    params,
    searchParams,
    requireMember(),
  ]);
  if (!UUID.test(id)) notFound();
  const [data, residents] = await Promise.all([
    staffData(me.householdId),
    householdResidents(me.householdId),
  ]);
  const p = data.providers.find((x) => x.id === id);
  if (!p) notFound();
  const now = new Date();
  const today = istToday(now);
  const nameOf = (uid: string | null) =>
    uid === me.userId
      ? "you"
      : (residents.find((r) => r.userId === uid)?.displayName ??
        "a former resident");
  const slots = data.slots.filter((s) => s.providerId === id);
  const absences = data.absences.filter((a) => a.providerId === id);
  const upcomingAbsences = absences
    .filter((a) => a.status === "reported" && a.dateTo >= today)
    .reverse();
  const pastAbsences = absences
    .filter((a) => !(a.status === "reported" && a.dateTo >= today))
    .slice(0, 10);
  const payments = data.payments.filter((x) => x.providerId === id);
  const proposals = data.proposals.filter((x) => x.providerId === id);
  const open = proposals.find((x) => x.status === "open");
  const active = p.status !== "ended";
  const others = activeResidents(residents).length;
  const cycleLabel =
    PAY_CYCLES.find((c) => c.cycle === p.payCycle)?.label.toLowerCase() ?? "";

  const step = p.payCycle === "monthly" ? 31 : p.payCycle === "weekly" ? 7 : 1;
  const periodValues = [
    ...new Set(
      [addDays(today, -step), today, addDays(today, step)].map((d) =>
        payPeriod(p.payCycle, d),
      ),
    ),
  ];
  const paidPeriods = new Set(
    payments.filter((x) => !x.reversed).map((x) => x.period),
  );
  const periods = periodValues.map((v) => ({
    value: v,
    label: periodLabel(v),
    paid: paidPeriods.has(v),
  }));
  const todayIso = ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const dueToday = slots.some((s) => s.weekday === todayIso);
  const isDone = data.done.has(`${id}:${today}`);

  return (
    <>
      {query.added ? (
        <Banner>
          Added. Next: their usual days, and propose their pay so everyone can
          agree it.
        </Banner>
      ) : null}
      {query.updated ? <Banner>Saved.</Banner> : null}
      {query.absence === "1" ? (
        <Banner>
          Recorded. The others will see it in their inbox
          {p.role === "cook" ? " and on the meals screen" : ""}.
        </Banner>
      ) : null}
      {query.absence === "cancelled" ? (
        <Banner>
          Cancelled. The others will see they&apos;re coming after all.
        </Banner>
      ) : null}
      {query.proposed ? (
        <Banner>
          Proposed. Your own yes is recorded; it applies once everyone agrees.
        </Banner>
      ) : null}
      {query.voted ? <Banner>Your answer is saved.</Banner> : null}
      {query.status ? (
        <Banner>
          {query.status === "paused"
            ? "Paused."
            : query.status === "ended"
              ? "Marked as no longer working here."
              : "Resumed."}
        </Banner>
      ) : null}
      {typeof query.error === "string" && ERRORS[query.error] ? (
        <Banner tone="warn">{ERRORS[query.error]}</Banner>
      ) : null}

      <section className="flex flex-col gap-1 card rounded-3xl p-5">
        <p className="text-lg font-semibold">
          {p.displayName} · {roleLabel(p.role)}
        </p>
        <p className="text-sm">
          {p.agreedSalaryPaise
            ? `${formatPaise(p.agreedSalaryPaise)} ${cycleLabel}, agreed by everyone`
            : "Pay not agreed yet"}
        </p>
        {p.phone ? (
          <a
            href={`tel:${p.phone}`}
            className="min-h-11 content-center text-sm underline"
          >
            Call {p.phone}
          </a>
        ) : null}
        {p.notes ? <p className="text-sm text-muted">{p.notes}</p> : null}
        <p className="text-xs text-muted">
          {p.status === "active"
            ? "Working with us"
            : p.status === "paused"
              ? "Paused"
              : "No longer works here"}
        </p>
        {active && dueToday && p.status === "active" ? (
          <form action={toggleDone}>
            <input type="hidden" name="providerId" value={p.id} />
            <input type="hidden" name="done" value={isDone ? "0" : "1"} />
            <button type="submit" className="min-h-11 text-sm underline">
              {isDone ? "Done today ✓ (undo)" : "Mark done today"}
            </button>
          </form>
        ) : null}
      </section>

      {/* ── Away ── */}
      <section
        aria-labelledby="away-title"
        className="flex flex-col gap-3 card rounded-3xl p-5"
      >
        <h2 id="away-title" className="font-semibold">
          Away
        </h2>
        {upcomingAbsences.length === 0 ? (
          <p className="text-sm text-muted">Nothing reported.</p>
        ) : null}
        <ul className="flex flex-col gap-3">
          {upcomingAbsences.map((a) => {
            const t = absenceText(a.role, a.dateFrom, a.dateTo, today);
            return (
              <li
                key={a.id}
                className="flex flex-col gap-2 rounded-2xl bg-warning-soft p-3 text-sm"
              >
                <span className="font-medium">{t.plain}</span>
                <span className="text-xs text-muted">
                  {a.reason
                    ? `${ABSENCE_REASONS.find((r) => r.reason === a.reason)?.label} · `
                    : ""}
                  reported by {nameOf(a.reportedBy)}
                  {a.replacementNote
                    ? ` · replacement: ${a.replacementNote}`
                    : ""}
                </span>
                <ShareButton
                  text={absenceShareText(
                    a.role,
                    a.dateFrom,
                    a.dateTo,
                    today,
                    a.replacementNote,
                  )}
                />
                <form action={cancelAbsence}>
                  <input type="hidden" name="providerId" value={p.id} />
                  <input type="hidden" name="absenceId" value={a.id} />
                  <button type="submit" className="min-h-11 text-sm underline">
                    They&apos;re coming after all
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
        {active ? (
          <details>
            <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
              Report an absence
            </summary>
            <form action={reportAbsence} className="mt-2 flex flex-col gap-3">
              <input type="hidden" name="providerId" value={p.id} />
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-sm">From</span>
                  <input
                    type="date"
                    name="from"
                    defaultValue={addDays(today, 1)}
                    required
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm">To (optional)</span>
                  <input type="date" name="to" className={inputClass} />
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-sm">Reason (optional)</span>
                <select name="reason" defaultValue="" className={inputClass}>
                  <option value="">Prefer not to say</option>
                  {ABSENCE_REASONS.map((r) => (
                    <option key={r.reason} value={r.reason}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-sm">Replacement (optional)</span>
                <input
                  name="note"
                  maxLength={200}
                  placeholder="e.g. we'll order in"
                  className={inputClass}
                />
              </label>
              <p className="text-xs text-muted">
                {others > 1
                  ? "Everyone else gets a note in their inbox."
                  : "Nobody else lives here yet."}
                {p.role === "cook"
                  ? " Those days are marked on the meals screen."
                  : ""}
              </p>
              <button type="submit" className={primaryButton}>
                Report absence
              </button>
            </form>
          </details>
        ) : null}
        {pastAbsences.length ? (
          <details className="text-sm">
            <summary className="min-h-11 cursor-pointer content-center text-muted">
              Earlier ({pastAbsences.length})
            </summary>
            <ul className="mt-1 flex flex-col gap-1 text-muted">
              {pastAbsences.map((a) => (
                <li key={a.id}>
                  {absenceText(a.role, a.dateFrom, a.dateTo, today).plain}
                  {a.status === "cancelled" ? " (cancelled)" : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {/* ── Schedule ── */}
      <section
        id="schedule"
        aria-labelledby="schedule-title"
        className="flex flex-col gap-3 card rounded-3xl p-5"
      >
        <h2 id="schedule-title" className="font-semibold">
          Usual days
        </h2>
        {slots.length === 0 ? (
          <p className="text-sm text-muted">No regular days yet.</p>
        ) : null}
        <ul className="flex flex-col gap-1 text-sm">
          {slots.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2">
              <span>
                {WEEKDAYS[s.weekday - 1]} {s.startTime}–{s.endTime}
                {s.tasks ? ` · ${s.tasks}` : ""}
              </span>
              {active ? (
                <form action={deleteSlot}>
                  <input type="hidden" name="providerId" value={p.id} />
                  <input type="hidden" name="slotId" value={s.id} />
                  <button
                    type="submit"
                    className="min-h-11 px-2 text-muted underline"
                    aria-label={`Remove ${WEEKDAYS[s.weekday - 1]} ${s.startTime}`}
                  >
                    Remove
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
        {active ? (
          <form action={addSlot} className="grid grid-cols-3 gap-2">
            <input type="hidden" name="providerId" value={p.id} />
            <label className="flex flex-col gap-1">
              <span className="text-sm">Day</span>
              <select name="weekday" defaultValue="1" className={inputClass}>
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i + 1}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm">From</span>
              <input
                type="time"
                name="start"
                defaultValue="07:00"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-sm">To</span>
              <input
                type="time"
                name="end"
                defaultValue="09:00"
                className={inputClass}
              />
            </label>
            <label className="col-span-3 flex flex-col gap-1">
              <span className="text-sm">Tasks (optional)</span>
              <input name="tasks" maxLength={200} className={inputClass} />
            </label>
            <button type="submit" className={`${secondaryButton} col-span-3`}>
              Add day
            </button>
          </form>
        ) : null}
      </section>

      {/* ── Pay ── */}
      <section
        id="pay"
        aria-labelledby="pay-title"
        className="flex flex-col gap-3 card rounded-3xl p-5"
      >
        <h2 id="pay-title" className="font-semibold">
          Pay
        </h2>
        {open ? (
          <OpenProposal
            proposal={open}
            providerId={p.id}
            meId={me.userId}
            now={now}
            nameOf={(u) =>
              residents.find((r) => r.userId === u)?.displayName ??
              "Former resident"
            }
          />
        ) : active ? (
          <details>
            <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
              {p.agreedSalaryPaise
                ? "Propose a change to their pay"
                : "Propose their pay"}
            </summary>
            <form action={proposeTerms} className="mt-2 flex flex-col gap-3">
              <input type="hidden" name="providerId" value={p.id} />
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-sm">Amount (₹)</span>
                  <input
                    name="salary"
                    defaultValue={
                      p.agreedSalaryPaise
                        ? paiseToInput(p.agreedSalaryPaise)
                        : ""
                    }
                    inputMode="decimal"
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm">Paid</span>
                  <select
                    name="payCycle"
                    defaultValue={p.payCycle}
                    className={inputClass}
                  >
                    {PAY_CYCLES.map((c) => (
                      <option key={c.cycle} value={c.cycle}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-sm">Why (optional)</span>
                <input name="note" maxLength={500} className={inputClass} />
              </label>
              <p className="text-xs text-muted">
                Everyone has to agree within 7 days. Silence isn&apos;t a yes.
              </p>
              <button type="submit" className={primaryButton}>
                Propose
              </button>
            </form>
          </details>
        ) : null}

        {active ? (
          <PayForm
            providerId={p.id}
            expenseId={crypto.randomUUID()}
            periods={periods}
            defaultAmount={
              p.agreedSalaryPaise ? paiseToInput(p.agreedSalaryPaise) : ""
            }
            shareText={`Recorded as a shared expense paid by you, split equally among the ${others} current residents. Pay them as you normally do; the app doesn't send money.`}
          />
        ) : null}

        {payments.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {payments.slice(0, 12).map((x) => (
              <li key={x.id}>
                <Link
                  href={`/finance/expenses/${x.expenseId}`}
                  className="underline"
                >
                  {periodLabel(x.period)}: {formatPaise(x.amountPaise)}
                </Link>
                <span className="text-muted">
                  {" "}
                  · paid by {nameOf(x.paidBy)} ·{" "}
                  {formatIstDateTime(x.createdAt)}
                  {x.reversed ? " · reversed" : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {active ? (
        <details className="card rounded-3xl p-4">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">
            Edit details
          </summary>
          <div className="mt-3">
            <ProviderForm
              defaults={{
                id: p.id,
                name: p.displayName,
                role: p.role,
                phone: p.phone ?? "",
                payCycle: p.payCycle,
                notes: p.notes ?? "",
                payAgreed: p.agreedSalaryPaise !== null,
              }}
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-4 text-sm">
            <StatusButton
              id={p.id}
              status={p.status === "paused" ? "active" : "paused"}
              label={p.status === "paused" ? "Resume" : "Pause (on a break)"}
            />
            <StatusButton
              id={p.id}
              status="ended"
              label="No longer works here"
            />
          </div>
        </details>
      ) : null}

      <Link
        href="/household/staff"
        className="min-h-11 content-center text-sm underline"
      >
        ← All staff
      </Link>
    </>
  );
}

function StatusButton({
  id,
  status,
  label,
}: {
  id: string;
  status: string;
  label: string;
}) {
  return (
    <form action={setStatus}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
      <button type="submit" className="min-h-11 text-muted underline">
        {label}
      </button>
    </form>
  );
}

function OpenProposal({
  proposal,
  providerId,
  meId,
  now,
  nameOf,
}: {
  proposal: import("@/server/household/staff").TermsProposal;
  providerId: string;
  meId: string;
  now: Date;
  nameOf: (id: string) => string;
}) {
  const tally = proposalTally({
    status: proposal.status,
    required: proposal.required,
    votes: proposal.votes,
    expiresAt: proposal.expiresAt,
    now,
  });
  const mine = proposal.votes.find((v) => v.userId === meId)?.response ?? null;
  const canVote = tally.state === "open" && proposal.required.includes(meId);
  const cycle = PAY_CYCLES.find(
    (c) => c.cycle === proposal.payCycle,
  )?.label.toLowerCase();
  const hidden = (
    <>
      <input type="hidden" name="providerId" value={providerId} />
      <input type="hidden" name="proposalId" value={proposal.id} />
      <input type="hidden" name="payloadHash" value={proposal.payloadHash} />
    </>
  );
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-accent-soft p-4">
      <p className="font-medium">
        Proposed by {nameOf(proposal.createdBy)}:{" "}
        {formatPaise(proposal.salaryPaise)} {cycle}
        {proposal.previousSalaryPaise
          ? ` (now ${formatPaise(proposal.previousSalaryPaise)})`
          : ""}
      </p>
      {proposal.description ? (
        <p className="text-sm">{proposal.description}</p>
      ) : null}
      <TallyLine tally={tally} nameOf={nameOf} />
      <p className="text-xs text-muted">
        Answer by {formatIstDateTime(proposal.expiresAt)}. If anyone hasn&apos;t
        answered by then, it isn&apos;t applied.
      </p>
      {canVote ? (
        <div className="flex flex-col gap-2">
          <form action={voteTerms}>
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
            <form action={voteTerms} className="mt-2 flex flex-col gap-2">
              {hidden}
              <input type="hidden" name="response" value="reject" />
              <input
                name="comment"
                maxLength={500}
                required
                placeholder="What would you change?"
                className={inputClass}
              />
              <button type="submit" className={secondaryButton}>
                Say no
              </button>
            </form>
          </details>
        </div>
      ) : null}
    </div>
  );
}
