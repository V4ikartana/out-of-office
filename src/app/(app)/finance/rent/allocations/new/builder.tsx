"use client";
import { formKey } from "@/lib/form-key";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  MAX_SCENARIOS,
  PAYMENT_MODES,
  RENT_METHODS,
  buildRentProposal,
  computeScenario,
  formatBp,
  formatPaise,
  type RentScenarioInput,
} from "@/domain/finance";
import { proposeRent, type ProposeState } from "../../actions";
import { chipClass, inputClass, primaryButton } from "../../ui";

interface Person {
  userId: string;
  displayName: string;
}

const LETTERS = ["A", "B", "C"];

/**
 * Rent builder (FSD §5.1): up to three scenarios side by side, a live paise check on each, and one
 * chosen scenario sent as a proposal. Drafts live only in this screen; nothing is saved until you propose.
 */
export function RentBuilder({
  formId,
  meId,
  people,
  rooms,
  initialScenario,
  currentMonth,
  earliestMonth,
}: {
  formId: string;
  meId: string;
  people: Person[];
  rooms: { id: string; name: string }[];
  initialScenario: RentScenarioInput | null;
  currentMonth: string;
  earliestMonth: string;
}) {
  const [state, action, pending] = useActionState<ProposeState, FormData>(
    proposeRent,
    { status: "idle" },
  );
  const blank = (): RentScenarioInput => ({
    total: initialScenario?.total ?? "",
    method: "custom",
    lines: people.map((p) => ({
      memberId: p.userId,
      roomId: "",
      amount: "",
      percent: "",
    })),
  });
  const [scenarios, setScenarios] = useState<RentScenarioInput[]>([
    initialScenario ?? blank(),
  ]);
  const [current, setCurrent] = useState(0);
  const [effectiveMonth, setEffectiveMonth] = useState(earliestMonth);
  const [dueDay, setDueDay] = useState("5");
  const [paymentMode, setPaymentMode] = useState("single_payer");
  const [landlordPayerId, setLandlordPayerId] = useState(meId);
  const [deadlineDays, setDeadlineDays] = useState("7");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [attempted, setAttempted] = useState(false);

  const ctx = {
    memberIds: people.map((p) => p.userId),
    roomIds: rooms.map((r) => r.id),
    seed: formId,
  };
  const results = scenarios.map((s) => computeScenario(s, ctx));
  const sc = scenarios[current];
  const scResult = results[current];
  const proposal = buildRentProposal(
    {
      id: formId,
      scenario: sc,
      effectiveMonth,
      dueDay,
      paymentMode,
      landlordPayerId,
      deadlineDays,
      note,
    },
    {
      meId,
      memberIds: ctx.memberIds,
      roomIds: ctx.roomIds,
      currentMonth,
      earliestMonth,
    },
  );
  const serverErrors = state.status === "error" ? (state.errors ?? []) : [];
  const errors = attempted
    ? [...(proposal.ok ? [] : proposal.errors), ...serverErrors]
    : serverErrors;
  const errorsFor = (field: string) =>
    errors
      .filter((e) => e.field === field)
      .map((e) => (
        <span
          key={e.field + e.message}
          role="alert"
          className="text-sm text-negative"
        >
          {e.message}
        </span>
      ));

  const update = (patch: Partial<RentScenarioInput>) =>
    setScenarios(
      scenarios.map((s, i) => (i === current ? { ...s, ...patch } : s)),
    );
  const updateLine = (
    memberId: string,
    patch: Partial<RentScenarioInput["lines"][number]>,
  ) =>
    update({
      lines: sc.lines.map((l) =>
        l.memberId === memberId ? { ...l, ...patch } : l,
      ),
    });
  const nameOf = (id: string) =>
    people.find((p) => p.userId === id)?.displayName ?? "Resident";
  const shareOf = (i: number, memberId: string) => {
    const r = results[i];
    if (r.ok)
      return r.lines.find((l) => l.memberId === memberId)?.amountPaise ?? null;
    return r.preview.find((p) => p.memberId === memberId)?.amountPaise ?? null;
  };

  return (
    <form
      key={formKey(state)} action={action}
      onSubmit={(e) => {
        setAttempted(true);
        if (!proposal.ok) e.preventDefault();
      }}
      noValidate
      className="flex flex-col gap-6"
    >
      <input type="hidden" name="id" value={formId} />
      <input type="hidden" name="scenario" value={JSON.stringify(sc)} />

      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Scenarios"
      >
        {scenarios.map((_, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === current}
            onClick={() => setCurrent(i)}
            className={`min-h-11 rounded-full px-4 text-sm font-medium ${i === current ? "bg-inverse text-inverse-ink" : "border border-line-strong"}`}
          >
            Scenario {LETTERS[i]}
          </button>
        ))}
        {scenarios.length < MAX_SCENARIOS ? (
          <button
            type="button"
            className="min-h-11 px-2 text-sm underline"
            onClick={() => {
              setScenarios([
                ...scenarios,
                { ...sc, lines: sc.lines.map((l) => ({ ...l })) },
              ]);
              setCurrent(scenarios.length);
            }}
          >
            + Compare another
          </button>
        ) : null}
        {scenarios.length > 1 ? (
          <button
            type="button"
            className="min-h-11 px-2 text-sm text-muted underline"
            onClick={() => {
              setScenarios(scenarios.filter((_, i) => i !== current));
              setCurrent(0);
            }}
          >
            Remove {LETTERS[current]}
          </button>
        ) : null}
      </div>

      <section
        className="flex flex-col gap-5 card rounded-3xl p-5"
        aria-label={`Scenario ${LETTERS[current]}`}
      >
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Monthly rent</span>
          <span className="relative">
            <span
              className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-2xl text-muted"
              aria-hidden="true"
            >
              ₹
            </span>
            <input
              value={sc.total}
              onChange={(e) => update({ total: e.target.value })}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              aria-label="Monthly rent in rupees"
              className={`${inputClass} h-16 pl-10 text-3xl font-semibold tabular-nums`}
            />
          </span>
          {errorsFor("total")}
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">How to split it</legend>
          <div className="flex flex-wrap gap-2">
            {RENT_METHODS.map((m) => (
              <label key={m.method} className={chipClass}>
                <input
                  type="radio"
                  className="sr-only"
                  checked={sc.method === m.method}
                  onChange={() => update({ method: m.method })}
                />
                {m.label}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted">
            {RENT_METHODS.find((m) => m.method === sc.method)?.hint}
          </p>
          {errorsFor("method")}
        </fieldset>

        <fieldset className="flex flex-col gap-4">
          <legend className="mb-2 text-sm font-medium">Each person</legend>
          {sc.lines.map((l) => (
            <div
              key={l.memberId}
              className="flex flex-col gap-2 border-t border-line pt-3"
            >
              <p className="font-medium">
                {nameOf(l.memberId)}
                {l.memberId === meId ? (
                  <span className="text-muted"> (you)</span>
                ) : null}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={l.roomId}
                  onChange={(e) =>
                    updateLine(l.memberId, { roomId: e.target.value })
                  }
                  aria-label={`Room for ${nameOf(l.memberId)}`}
                  className={inputClass}
                >
                  <option value="">
                    {sc.method === "fixed" ? "Choose a room" : "No room"}
                  </option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                {sc.method === "percentage" ? (
                  <input
                    value={l.percent}
                    onChange={(e) =>
                      updateLine(l.memberId, { percent: e.target.value })
                    }
                    inputMode="decimal"
                    placeholder="%"
                    aria-label={`Percentage for ${nameOf(l.memberId)}`}
                    className={`${inputClass} tabular-nums`}
                  />
                ) : (
                  <input
                    value={l.amount}
                    onChange={(e) =>
                      updateLine(l.memberId, { amount: e.target.value })
                    }
                    inputMode="decimal"
                    placeholder="₹"
                    aria-label={`Amount for ${nameOf(l.memberId)} in rupees`}
                    className={`${inputClass} tabular-nums`}
                  />
                )}
              </div>
              {sc.method === "percentage" &&
              shareOf(current, l.memberId) != null ? (
                <p className="text-xs text-muted">
                  = {formatPaise(shareOf(current, l.memberId)!)}
                </p>
              ) : null}
              {errorsFor(`line:${l.memberId}`)}
            </div>
          ))}
          {rooms.length === 0 ? (
            <p className="text-xs text-muted">
              No rooms yet.{" "}
              <Link href="/finance/rent/rooms" className="underline">
                Add rooms
              </Link>{" "}
              to split by room.
            </p>
          ) : null}
        </fieldset>

        <p
          className={`rounded-2xl p-3 text-sm ${scResult.ok ? "bg-accent-soft" : "bg-surface-sunken"}`}
          role="status"
          aria-live="polite"
        >
          {scResult.ok
            ? `Adds up exactly: ${formatPaise(scResult.total)}.`
            : scResult.difference != null && scResult.difference !== 0
              ? scResult.difference < 0
                ? `Short by ${formatPaise(-scResult.difference)}.`
                : `Over by ${formatPaise(scResult.difference)}.`
              : scResult.bpDifference != null && scResult.bpDifference !== 0
                ? `Percentages are ${scResult.bpDifference < 0 ? "under" : "over"} 100% by ${formatBp(Math.abs(scResult.bpDifference))}.`
                : "Fill in the rent and each person's share."}
        </p>
        {errorsFor("lines")}
      </section>

      {scenarios.length > 1 ? (
        <section
          className="overflow-x-auto card rounded-3xl p-5"
          aria-labelledby="compare-title"
        >
          <h2 id="compare-title" className="mb-2 font-semibold">
            Side by side
          </h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th scope="col" className="py-2 font-medium">
                  Resident
                </th>
                {scenarios.map((_, i) => (
                  <th
                    key={i}
                    scope="col"
                    className="py-2 text-right font-medium"
                  >
                    {LETTERS[i]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.userId} className="border-t border-line">
                  <th scope="row" className="py-2 text-left font-normal">
                    {p.displayName}
                  </th>
                  {scenarios.map((_, i) => {
                    const v = shareOf(i, p.userId);
                    return (
                      <td key={i} className="py-2 text-right tabular-nums">
                        {v != null ? formatPaise(v) : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="border-t border-line-strong">
                <th
                  scope="row"
                  className="py-2 text-left font-normal text-muted"
                >
                  Adds up?
                </th>
                {results.map((r, i) => (
                  <td key={i} className="py-2 text-right">
                    {r.ok ? "Yes" : "Not yet"}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">
            The scenario you&apos;re editing ({LETTERS[current]}) is the one
            that gets proposed.
          </p>
        </section>
      ) : null}

      <section
        className="flex flex-col gap-5 card rounded-3xl p-5"
        aria-labelledby="terms-title"
      >
        <h2 id="terms-title" className="font-semibold">
          Terms
        </h2>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Starts from</span>
          <input
            type="month"
            name="effectiveMonth"
            min={earliestMonth}
            value={effectiveMonth}
            onChange={(e) => setEffectiveMonth(e.target.value)}
            className={inputClass}
          />
          {errorsFor("effectiveMonth")}
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Due on day of the month</span>
          <input
            name="dueDay"
            value={dueDay}
            onChange={(e) => setDueDay(e.target.value)}
            inputMode="numeric"
            className={inputClass}
          />
          {errorsFor("dueDay")}
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">
            Who pays the landlord?
          </legend>
          <div className="flex flex-col gap-2">
            {PAYMENT_MODES.map((m) => (
              <label key={m.mode} className="flex min-h-11 items-start gap-3">
                <input
                  type="radio"
                  name="paymentMode"
                  value={m.mode}
                  checked={paymentMode === m.mode}
                  onChange={() => setPaymentMode(m.mode)}
                  className="mt-1 size-5"
                />
                <span>
                  <span className="block text-sm font-medium">{m.label}</span>
                  <span className="block text-xs text-muted">{m.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {errorsFor("paymentMode")}
        </fieldset>
        {paymentMode === "single_payer" ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">Who pays the landlord</span>
            <select
              name="landlordPayerId"
              value={landlordPayerId}
              onChange={(e) => setLandlordPayerId(e.target.value)}
              className={inputClass}
            >
              {people.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.displayName}
                </option>
              ))}
            </select>
            {errorsFor("landlordPayerId")}
          </label>
        ) : (
          <input type="hidden" name="landlordPayerId" value="" />
        )}
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            Days everyone has to answer
          </span>
          <input
            name="deadlineDays"
            value={deadlineDays}
            onChange={(e) => setDeadlineDays(e.target.value)}
            inputMode="numeric"
            className={inputClass}
          />
          <span className="text-xs text-muted">
            If anyone hasn&apos;t agreed by then, it expires and nothing
            changes.
          </span>
          {errorsFor("deadlineDays")}
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Title (optional)</span>
          <input
            name="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="Rent plan"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Why this split (optional)</span>
          <textarea
            name="note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
            className={`${inputClass} h-auto py-3`}
          />
          {errorsFor("note")}
        </label>
      </section>

      <p className="rounded-2xl bg-surface p-4 text-sm text-muted">
        Proposing counts as your own yes. It starts only when every resident
        agrees; one &quot;no&quot; or the deadline passing closes it, and the
        current rent stays as it is.
      </p>
      {errorsFor("form")}
      <div className="flex flex-col gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? "Sending…" : `Propose scenario ${LETTERS[current]}`}
        </button>
        <Link
          href="/finance/rent"
          className="flex min-h-11 items-center justify-center text-sm text-muted underline"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
