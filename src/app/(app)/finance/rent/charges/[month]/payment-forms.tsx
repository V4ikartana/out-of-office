"use client";
import { formKey } from "@/lib/form-key";

import { useActionState, useState } from "react";
import {
  PAYMENT_METHODS,
  buildRentPayment,
  type RentPaymentContext,
} from "@/domain/finance";
import {
  recordRentPayment,
  reverseRentPayment,
  type PaymentState,
  type SimpleState,
} from "../../actions";
import { chipClass, inputClass, primaryButton } from "../../ui";

export function RentPaymentForm({
  chargeId,
  formId,
  ctx,
  initialAmount,
  heading,
}: {
  chargeId: string;
  formId: string;
  ctx: RentPaymentContext;
  initialAmount: string;
  heading: string;
}) {
  const [state, action, pending] = useActionState<PaymentState, FormData>(
    recordRentPayment,
    { status: "idle" },
  );
  const [amount, setAmount] = useState(initialAmount);
  const [paidOn, setPaidOn] = useState(ctx.today);
  const [method, setMethod] = useState("upi");
  const [reference, setReference] = useState("");
  const [attempted, setAttempted] = useState(false);
  const result = buildRentPayment(
    { id: formId, amount, paidOn, method, reference },
    ctx,
  );
  const serverErrors = state.status === "error" ? (state.errors ?? []) : [];
  const errors = attempted
    ? [...(result.ok ? [] : result.errors), ...serverErrors]
    : serverErrors;
  const errorsFor = (field: string) =>
    errors
      .filter((e) => e.field === field)
      .map((e) => (
        <span key={e.message} role="alert" className="text-sm text-negative">
          {e.message}
        </span>
      ));
  const single = ctx.mode === "single_payer";

  return (
    <form
      key={formKey(state)} action={action}
      onSubmit={(e) => {
        setAttempted(true);
        if (!result.ok) e.preventDefault();
      }}
      noValidate
      className="flex flex-col gap-5 card rounded-3xl p-5"
    >
      <h2 className="font-semibold">{heading}</h2>
      <input type="hidden" name="chargeId" value={chargeId} />
      <input type="hidden" name="id" value={formId} />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Amount paid</span>
        <input
          name="amount"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          autoComplete="off"
          readOnly={single}
          className={`${inputClass} tabular-nums`}
        />
        {single ? (
          <span className="text-xs text-muted">
            The full rent. Part payments aren&apos;t supported when one person
            pays.
          </span>
        ) : null}
        {errorsFor("amount")}
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Paid on</span>
        <input
          type="date"
          name="paidOn"
          value={paidOn}
          max={ctx.today}
          onChange={(e) => setPaidOn(e.target.value)}
          className={inputClass}
        />
        {errorsFor("paidOn")}
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">How?</legend>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_METHODS.map((m) => (
            <label key={m.method} className={chipClass}>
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
        <span className="text-sm font-medium">Reference (optional)</span>
        <input
          name="reference"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          maxLength={60}
          placeholder="e.g. last 4 digits of the UPI reference"
          className={inputClass}
        />
        <span className="text-xs text-muted">
          Never a UPI PIN, card number or password.
        </span>
        {errorsFor("reference")}
      </label>
      {single ? (
        <p className="text-sm text-muted">
          Recording this puts everyone else&apos;s share on the ledger as owed
          to you. OOO never moves money itself.
        </p>
      ) : (
        <p className="text-sm text-muted">
          This marks your share as paid to the landlord. Balances between
          residents don&apos;t change.
        </p>
      )}
      {errorsFor("form")}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Recording…" : "Record payment"}
      </button>
    </form>
  );
}

export function ReverseRentPayment({
  paymentId,
  formId,
}: {
  paymentId: string;
  formId: string;
}) {
  const [state, action, pending] = useActionState<SimpleState, FormData>(
    reverseRentPayment,
    { status: "idle" },
  );
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) {
    return (
      <button
        type="button"
        className="min-h-11 text-sm text-muted underline"
        onClick={() => setOpen(true)}
      >
        This was wrong
      </button>
    );
  }
  return (
    <form key={formKey(state)} action={action} className="flex flex-col gap-2">
      <input type="hidden" name="paymentId" value={paymentId} />
      <input type="hidden" name="formId" value={formId} />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Why reverse it?</span>
        <input
          name="reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          placeholder="e.g. bank transfer bounced"
          className={inputClass}
        />
      </label>
      <p className="text-xs text-muted">
        The payment stays in the history, marked reversed. Any ledger effect is
        undone with a correcting entry.
      </p>
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 text-sm font-semibold underline"
        >
          {pending ? "Reversing…" : "Reverse payment"}
        </button>
        <button
          type="button"
          className="min-h-11 text-sm text-muted underline"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
      {state.status === "error" ? (
        <span role="alert" className="text-sm text-negative">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
