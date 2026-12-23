"use client";
import { formKey } from "@/lib/form-key";

import { useActionState, useState } from "react";
import {
  formatPaise,
  paiseToInput,
  parsePercent,
  type Paise,
} from "@/domain/finance";
import {
  addCashback,
  bookCashback,
  rejectCashback,
  type CashbackState,
} from "../../cashback/actions";

const input =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";
const chip =
  "flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong px-4 text-sm font-medium select-none has-[:checked]:border-transparent has-[:checked]:bg-inverse has-[:checked]:text-inverse-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus";
const secondary =
  "h-11 rounded-xl border border-line-strong px-4 text-sm font-medium";

function Errors({ state, field }: { state: CashbackState; field?: string }) {
  const list =
    state.errors?.filter((e) =>
      field ? e.field === field : e.field === "form",
    ) ?? [];
  return list.map((e) => (
    <p key={e.message} role="alert" className="text-sm text-negative">
      {e.message}
    </p>
  ));
}

/** Expected cashback, by amount or rate. Information only until it's confirmed as arrived. */
export function AddCashbackForm({
  expenseId,
  formId,
  total,
  headroom,
}: {
  expenseId: string;
  formId: string;
  total: Paise;
  headroom: Paise;
}) {
  const [state, action, pending] = useActionState<CashbackState, FormData>(
    addCashback,
    { status: "idle" },
  );
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"amount" | "percent">("percent");
  const [value, setValue] = useState("");

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={secondary}>
        Add cashback on this
      </button>
    );
  }

  let preview: string | null = null;
  if (mode === "percent" && value.trim()) {
    try {
      const bp = parsePercent(value);
      if (bp > 0 && bp <= 10_000)
        preview = `That's ${formatPaise(Math.floor((total * bp) / 10_000))} on ${formatPaise(total)}.`;
    } catch {
      preview = null;
    }
  }

  return (
    <form
      key={formKey(state)} action={action}
      className="flex flex-col gap-4 rounded-2xl border border-line-strong p-4"
    >
      <input type="hidden" name="expenseId" value={expenseId} />
      <input type="hidden" name="formId" value={formId} />
      <input type="hidden" name="mode" value={mode} />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Card or offer (optional)</span>
        <input
          name="program"
          maxLength={40}
          placeholder="e.g. Demo card 1"
          className={input}
        />
        <span className="text-xs text-muted">
          A nickname only. Please don&apos;t store card numbers here.
        </span>
      </label>
      <Errors state={state} field="program" />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">How much?</legend>
        <div className="flex gap-2">
          <label className={chip}>
            <input
              type="radio"
              className="sr-only"
              checked={mode === "percent"}
              onChange={() => setMode("percent")}
            />
            Rate %
          </label>
          <label className={chip}>
            <input
              type="radio"
              className="sr-only"
              checked={mode === "amount"}
              onChange={() => setMode("amount")}
            />
            Amount ₹
          </label>
        </div>
        <input
          name="value"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={mode === "percent" ? "e.g. 5" : "e.g. 50"}
          aria-label={
            mode === "percent"
              ? "Cashback rate in percent"
              : "Cashback amount in rupees"
          }
          className={`${input} tabular-nums`}
        />
        {preview ? <p className="text-xs text-muted">{preview}</p> : null}
        <p className="text-xs text-muted">
          Up to {formatPaise(headroom)} on this expense.
        </p>
      </fieldset>
      <Errors state={state} field="value" />
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" name="arrived" value="yes" className="size-5" />
        It&apos;s already in my account
      </label>
      <p className="text-xs text-muted">
        Until it arrives it&apos;s shown as provisional and doesn&apos;t change
        anyone&apos;s balance. Once it does, everyone&apos;s share of this
        expense goes down by the same split.
      </p>
      <Errors state={state} />
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="h-12 flex-1 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save cashback"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="h-12 rounded-xl border border-line-strong px-4"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The recipient's controls for one reward: confirm it arrived, say it didn't, or record a claw-back. */
export function RewardActions({
  expenseId,
  rewardId,
  creditFormId,
  clawbackFormId,
  suggestedCredit,
  credited,
  canReject,
}: {
  expenseId: string;
  rewardId: string;
  creditFormId: string;
  clawbackFormId: string;
  suggestedCredit: Paise;
  credited: Paise;
  canReject: boolean;
}) {
  const [open, setOpen] = useState<null | "credit" | "clawback" | "reject">(
    null,
  );
  const [bookState, bookAction, booking] = useActionState<
    CashbackState,
    FormData
  >(bookCashback, { status: "idle" });
  const [rejectState, rejectAction, rejecting] = useActionState<
    CashbackState,
    FormData
  >(rejectCashback, { status: "idle" });

  if (open === null) {
    return (
      <div className="mt-3 flex flex-wrap gap-2">
        {suggestedCredit > 0 ? (
          <button
            type="button"
            className={secondary}
            onClick={() => setOpen("credit")}
          >
            Confirm it arrived
          </button>
        ) : null}
        {canReject ? (
          <button
            type="button"
            className={secondary}
            onClick={() => setOpen("reject")}
          >
            It didn&apos;t arrive
          </button>
        ) : null}
        {credited > 0 ? (
          <button
            type="button"
            className={secondary}
            onClick={() => setOpen("clawback")}
          >
            Clawed back
          </button>
        ) : null}
      </div>
    );
  }

  if (open === "reject") {
    return (
      <form
        key={formKey(rejectState)} action={rejectAction}
        className="mt-3 flex flex-col gap-3 rounded-2xl border border-line-strong p-4"
      >
        <input type="hidden" name="expenseId" value={expenseId} />
        <input type="hidden" name="rewardId" value={rewardId} />
        <p className="text-sm">
          Mark this cashback as never arrived? Balances don&apos;t change; it
          just stops showing as expected.
        </p>
        <Errors state={rejectState} />
        <div className="flex gap-3">
          <button
            type="submit"
            disabled={rejecting}
            className="h-11 flex-1 rounded-xl bg-inverse font-semibold text-inverse-ink disabled:opacity-60"
          >
            {rejecting ? "Saving…" : "Yes, it didn't arrive"}
          </button>
          <button
            type="button"
            onClick={() => setOpen(null)}
            className="h-11 rounded-xl border border-line-strong px-4"
          >
            Back
          </button>
        </div>
      </form>
    );
  }

  const credit = open === "credit";
  return (
    <form
      key={formKey(bookState)} action={bookAction}
      className="mt-3 flex flex-col gap-3 rounded-2xl border border-line-strong p-4"
    >
      <input type="hidden" name="expenseId" value={expenseId} />
      <input type="hidden" name="rewardId" value={rewardId} />
      <input
        type="hidden"
        name="formId"
        value={credit ? creditFormId : clawbackFormId}
      />
      <input
        type="hidden"
        name="direction"
        value={credit ? "credit" : "clawback"}
      />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          {credit ? "How much arrived?" : "How much was taken back?"}
        </span>
        <input
          name="amount"
          inputMode="decimal"
          defaultValue={paiseToInput(credit ? suggestedCredit : credited)}
          className={`${input} tabular-nums`}
        />
      </label>
      <Errors state={bookState} field="amount" />
      <p className="text-xs text-muted">
        {credit
          ? "Everyone who shares this expense gets their part of it, split the same way as the expense."
          : "Everyone's share goes back up by the same split. The original credit stays on record."}
      </p>
      <Errors state={bookState} />
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={booking}
          className="h-11 flex-1 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60"
        >
          {booking ? "Saving…" : credit ? "Confirm" : "Record claw-back"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(null)}
          className="h-11 rounded-xl border border-line-strong px-4"
        >
          Back
        </button>
      </div>
    </form>
  );
}
