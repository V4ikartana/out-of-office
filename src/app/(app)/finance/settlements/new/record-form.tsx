"use client";
import { formKey } from "@/lib/form-key";

import Link from "next/link";
import { useActionState, useState } from "react";
import { PAYMENT_METHODS, buildSettlement, formatPaise, paiseToInput, suggestedAmount, type Transfer } from "@/domain/finance";
import { recordSettlement, type RecordState } from "../actions";

const input =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";
const chip =
  "flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong px-4 text-sm font-medium select-none has-[:checked]:border-transparent has-[:checked]:bg-inverse has-[:checked]:text-inverse-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus";

export function RecordForm({
  formId,
  meId,
  recipients,
  memberIds,
  plan,
  initialTo,
  initialAmount,
}: {
  formId: string;
  meId: string;
  recipients: { userId: string; displayName: string }[];
  memberIds: string[];
  plan: Transfer[];
  initialTo: string;
  initialAmount: string;
}) {
  const [state, action, pending] = useActionState<RecordState, FormData>(recordSettlement, { status: "idle" });
  const [toId, setToId] = useState(initialTo);
  const [amount, setAmount] = useState(initialAmount);
  const [method, setMethod] = useState("upi");
  const [reference, setReference] = useState("");
  const [attempted, setAttempted] = useState(false);

  const result = buildSettlement({ id: formId, toId, amount, method, reference }, { meId, memberIds, plan });
  const serverErrors = state.status === "error" ? (state.errors ?? []) : [];
  const errors = attempted ? [...(result.ok ? [] : result.errors), ...serverErrors] : serverErrors;
  const errorsFor = (field: string) =>
    errors
      .filter((e) => e.field === field)
      .map((e) => (
        <span key={e.message} role="alert" className="text-sm text-negative">
          {e.message}
        </span>
      ));
  const owed = toId ? suggestedAmount(plan, meId, toId) : 0;

  return (
    <form
      key={formKey(state)} action={action}
      onSubmit={(e) => {
        setAttempted(true);
        if (!result.ok) e.preventDefault();
      }}
      noValidate
      className="flex flex-col gap-6"
    >
      <input type="hidden" name="id" value={formId} />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Who did you pay?</legend>
        <div className="flex flex-wrap gap-2">
          {recipients.map((r) => (
            <label key={r.userId} className={chip}>
              <input
                type="radio"
                name="toId"
                value={r.userId}
                className="sr-only"
                checked={toId === r.userId}
                onChange={() => {
                  setToId(r.userId);
                  const suggested = suggestedAmount(plan, meId, r.userId);
                  if (suggested > 0 && !amount) setAmount(paiseToInput(suggested));
                }}
              />
              {r.displayName}
            </label>
          ))}
        </div>
        {owed > 0 ? (
          <p className="text-xs text-muted">
            The suggested settle-up has you paying them {formatPaise(owed)}.{" "}
            <button type="button" className="min-h-11 underline" onClick={() => setAmount(paiseToInput(owed))}>
              Use this amount
            </button>
          </p>
        ) : null}
        {errorsFor("toId")}
      </fieldset>

      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Amount paid</span>
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-2xl text-muted" aria-hidden="true">
            ₹
          </span>
          <input
            name="amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            className={`${input} h-16 pl-10 text-3xl font-semibold tabular-nums`}
          />
        </span>
        {errorsFor("amount")}
        {result.ok && result.warning ? (
          <span className="rounded-xl bg-warning-soft p-3 text-sm" role="status">
            {result.warning}
          </span>
        ) : null}
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">How?</legend>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_METHODS.map((m) => (
            <label key={m.method} className={chip}>
              <input
                type="radio"
                name="method"
                value={m.method}
                className="sr-only"
                checked={method === m.method}
                onChange={() => setMethod(m.method)}
              />
              {m.label}
            </label>
          ))}
        </div>
        {errorsFor("method")}
      </fieldset>

      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Note (optional)</span>
        <input
          name="reference"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          maxLength={60}
          placeholder="e.g. last 4 digits of the UPI reference"
          className={input}
        />
        <span className="text-xs text-muted">Never a UPI PIN, card number or password.</span>
        {errorsFor("reference")}
      </label>

      <p className="rounded-2xl bg-surface p-4 text-sm text-muted">
        This records that you paid. Balances change once they confirm they got it, so nobody is marked as paid on one side&apos;s
        word alone. OOO never moves money itself.
      </p>

      {errorsFor("form")}
      <div className="flex flex-col gap-3">
        <button type="submit" disabled={pending} className="h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60">
          {pending ? "Recording…" : "Record payment"}
        </button>
        <Link href="/finance" className="flex min-h-11 items-center justify-center text-sm text-muted underline">
          Cancel
        </Link>
      </div>
    </form>
  );
}
