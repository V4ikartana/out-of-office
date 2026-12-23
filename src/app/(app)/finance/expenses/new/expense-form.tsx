"use client";
import { formKey } from "@/lib/form-key";

import type { EditValues } from "@/domain/finance/amend";
import Link from "next/link";
import { useActionState, useState } from "react";
import {
  EXPENSE_CATEGORIES,
  SPLIT_METHODS,
  buildExpenseDraft,
  formatPaise,
  parsePercent,
  parseRupees,
  type ExpenseField,
  type ExpenseFormInput,
  type ExpenseFormItem,
  type SplitMethod,
} from "@/domain/finance";
import { postExpense, type ExpenseActionState } from "../actions";

export interface FormResident {
  userId: string;
  displayName: string;
}

const input =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";
const chip =
  "flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong px-4 text-sm font-medium select-none has-[:checked]:border-transparent has-[:checked]:bg-inverse has-[:checked]:text-inverse-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus";
const sectionTitle = "text-sm font-medium";

/** Sum of the typed values, or null while any of them is unparseable. */
function sumOf(values: string[], parse: (s: string) => number): number | null {
  let total = 0;
  for (const v of values) {
    if (!v.trim()) continue;
    try {
      total += parse(v);
    } catch {
      return null;
    }
  }
  return total;
}

/** Prefill from bought grocery items (FSD §6.2): the items are linked when the expense posts. */
export interface ExpensePreset {
  groceryItemIds: string[];
  title: string;
  category: string;
  payerId: string;
  items: ExpenseFormItem[];
  /** From a read receipt (FSD §8.3): figures to check, never posted without the resident's confirm. */
  amount?: string;
  expenseDate?: string;
  /** Paying a recurring bill (FSD §6.2): linked when the expense posts, split between its agreed people. */
  billInstanceId?: string;
  participants?: string[];
  /** A short explanation shown above the form (brokerage, paying for someone else; D-070). */
  note?: string;
  /** Editing a posted expense (D-059): the original's id and its values. */
  edit?: { expenseId: string; values: EditValues };
}

export function ExpenseForm({
  formId,
  residents,
  meId,
  today,
  preset,
}: {
  formId: string;
  residents: FormResident[];
  meId: string;
  today: string;
  preset?: ExpensePreset;
}) {
  const [state, action, pending] = useActionState<ExpenseActionState, FormData>(
    postExpense,
    { status: "idle" },
  );
  const everyone = residents.map((r) => r.userId);
  const nameOf = (id: string) =>
    residents.find((r) => r.userId === id)?.displayName ?? "Resident";

  const ev = preset?.edit?.values;
  const [amount, setAmount] = useState(ev?.amount ?? preset?.amount ?? "");
  const [title, setTitle] = useState(ev?.title ?? preset?.title ?? "");
  const [category, setCategory] = useState(ev?.category ?? preset?.category ?? "other");
  const [expenseDate, setExpenseDate] = useState(ev?.expenseDate ?? preset?.expenseDate ?? today);
  const [payerId, setPayerId] = useState(ev?.payerId ?? preset?.payerId ?? meId);
  const [multiPayer, setMultiPayer] = useState(ev?.multiPayer ?? false);
  const [payerAmounts, setPayerAmounts] = useState<Record<string, string>>(ev?.payerAmounts ?? {});
  const [method, setMethod] = useState<SplitMethod>(
    ev?.method ?? (preset?.items.length ? "item" : "equal"),
  );
  const [participants, setParticipants] = useState<string[]>(ev?.participants.length ? ev.participants : (preset?.participants ?? everyone));
  const [values, setValues] = useState<Record<string, string>>(ev?.values ?? {});
  const [items, setItems] = useState<ExpenseFormItem[]>(
    ev?.items.length
      ? ev.items
      : preset?.items.length
        ? preset.items
        : [{ label: "", amount: "", participants: everyone }],
  );
  const [notes, setNotes] = useState(ev?.notes ?? "");
  const [attempted, setAttempted] = useState(false);

  const formInput: ExpenseFormInput = {
    id: formId,
    title,
    category,
    expenseDate,
    amount,
    payerId,
    multiPayer,
    payerAmounts,
    method,
    participants,
    values,
    items,
    notes,
  };
  // Cheap and pure: recompute on every render so the preview always matches what the server will check.
  const result = buildExpenseDraft(formInput, { memberIds: everyone, today });

  const serverErrors = state.status === "error" ? (state.errors ?? []) : [];
  const shownErrors = attempted
    ? [...(result.ok ? [] : result.errors), ...serverErrors]
    : serverErrors;
  const errorsFor = (field: ExpenseField) =>
    shownErrors.filter((e) => e.field === field).map((e) => e.message);

  const toggle = (list: string[], id: string) =>
    list.includes(id)
      ? list.filter((x) => x !== id)
      : everyone.filter((x) => x === id || list.includes(x));

  const unit = method === "fixed" ? "₹" : method === "percent" ? "%" : "×";
  const valueSum =
    method === "fixed"
      ? sumOf(
          participants.map((id) => values[id] ?? ""),
          parseRupees,
        )
      : method === "percent"
        ? sumOf(
            participants.map((id) => values[id] ?? ""),
            parsePercent,
          )
        : null;
  const total = result.total;

  return (
    <form
      key={formKey(state)} action={action}
      onSubmit={(e) => {
        setAttempted(true);
        if (!result.ok) e.preventDefault();
      }}
      className="flex flex-col gap-6"
      noValidate
    >
      <input type="hidden" name="payload" value={JSON.stringify(formInput)} />
      {preset?.note ? <p className="rounded-2xl bg-accent-soft p-4 text-sm">{preset.note}</p> : null}
      {preset?.edit ? (
        <section className="flex flex-col gap-2 rounded-2xl bg-accent-soft p-4 text-sm">
          <input type="hidden" name="amends" value={preset.edit.expenseId} />
          <p>
            Editing an expense. Saving reverses the original and posts this corrected one, so everyone can see what
            changed. Nothing is overwritten.
          </p>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">What changed?</span>
            <input name="reason" required maxLength={280} placeholder="Wrong amount, forgot someone…" className="min-h-11 rounded-xl border border-line-strong bg-surface px-3" />
          </label>
        </section>
      ) : null}
      {preset?.billInstanceId ? (
        <>
          <input type="hidden" name="billInstance" value={preset.billInstanceId} />
          <p className="rounded-2xl bg-accent-soft p-4 text-sm">
            Paying a recurring bill. Check the amount; it&apos;s split between the people agreed for this bill.
          </p>
        </>
      ) : null}
      {preset?.groceryItemIds.length ? (
        <>
          <input
            type="hidden"
            name="groceryItems"
            value={JSON.stringify(preset.groceryItemIds)}
          />
          <p className="rounded-2xl bg-accent-soft p-4 text-sm">
            For{" "}
            {preset.groceryItemIds.length === 1
              ? "1 bought grocery item"
              : `${preset.groceryItemIds.length} bought grocery items`}
            . Fill in what each cost, or switch to one total. Once posted, these
            items are linked to this expense and can&apos;t be added to another
            one.
          </p>
        </>
      ) : null}

      <label className="flex flex-col gap-2">
        <span className={sectionTitle}>Amount</span>
        <span className="relative">
          <span
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-2xl text-muted"
            aria-hidden="true"
          >
            ₹
          </span>
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            aria-invalid={errorsFor("amount").length > 0}
            aria-describedby="amount-error"
            className={`${input} h-16 pl-10 text-3xl font-semibold tabular-nums`}
          />
        </span>
        <FieldErrors id="amount-error" messages={errorsFor("amount")} />
      </label>

      <label className="flex flex-col gap-2">
        <span className={sectionTitle}>What was it for?</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          placeholder="Groceries, Wi-Fi bill, gas cylinder…"
          aria-invalid={errorsFor("title").length > 0}
          aria-describedby="title-error"
          className={input}
        />
        <FieldErrors id="title-error" messages={errorsFor("title")} />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-2">
          <span className={sectionTitle}>Category</span>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={input}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </select>
          <FieldErrors messages={errorsFor("category")} />
        </label>
        <label className="flex flex-col gap-2">
          <span className={sectionTitle}>Paid on</span>
          <input
            type="date"
            value={expenseDate}
            max={today}
            onChange={(e) => setExpenseDate(e.target.value)}
            className={input}
          />
          <FieldErrors messages={errorsFor("expenseDate")} />
        </label>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className={`${sectionTitle} mb-2`}>Paid by</legend>
        {!multiPayer ? (
          <div className="flex flex-wrap gap-2">
            {residents.map((r) => (
              <label key={r.userId} className={chip}>
                <input
                  type="radio"
                  name="payer-choice"
                  className="sr-only"
                  checked={payerId === r.userId}
                  onChange={() => setPayerId(r.userId)}
                />
                {r.userId === meId ? `${r.displayName} (you)` : r.displayName}
              </label>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {residents.map((r) => (
              <AmountRow
                key={r.userId}
                label={
                  r.userId === meId ? `${r.displayName} (you)` : r.displayName
                }
                unit="₹"
                value={payerAmounts[r.userId] ?? ""}
                onChange={(v) =>
                  setPayerAmounts({ ...payerAmounts, [r.userId]: v })
                }
              />
            ))}
            <RunningTotal
              label="Paid so far"
              sum={sumOf(Object.values(payerAmounts), parseRupees)}
              target={total}
              format={(n) => formatPaise(n)}
            />
          </div>
        )}
        <button
          type="button"
          onClick={() => setMultiPayer(!multiPayer)}
          className="min-h-11 self-start text-sm text-accent-text underline underline-offset-4"
        >
          {multiPayer ? "Just one person paid" : "Several people paid"}
        </button>
        <FieldErrors messages={errorsFor("payers")} />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className={`${sectionTitle} mb-2`}>How to split</legend>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {SPLIT_METHODS.map((m) => (
            <label key={m.method} className={`${chip} shrink-0`}>
              <input
                type="radio"
                name="method-choice"
                className="sr-only"
                checked={method === m.method}
                onChange={() => setMethod(m.method)}
              />
              {m.label}
            </label>
          ))}
        </div>
      </fieldset>

      {method !== "item" ? (
        <fieldset className="flex flex-col gap-3">
          <legend className={`${sectionTitle} mb-2`}>Split between</legend>
          <div className="flex flex-wrap gap-2">
            {residents.map((r) => (
              <label key={r.userId} className={chip}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={participants.includes(r.userId)}
                  onChange={() =>
                    setParticipants(toggle(participants, r.userId))
                  }
                />
                {r.userId === meId ? `${r.displayName} (you)` : r.displayName}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted">
            Leave out anyone who didn&apos;t share this. They won&apos;t be
            charged anything.
          </p>
          <FieldErrors messages={errorsFor("participants")} />

          {method !== "equal" && participants.length > 0 ? (
            <div className="flex flex-col gap-2">
              {participants.map((id) => (
                <AmountRow
                  key={id}
                  label={id === meId ? `${nameOf(id)} (you)` : nameOf(id)}
                  unit={unit}
                  value={values[id] ?? ""}
                  inputMode={method === "weight" ? "numeric" : "decimal"}
                  onChange={(v) => setValues({ ...values, [id]: v })}
                />
              ))}
              {method === "fixed" ? (
                <RunningTotal
                  label="Assigned"
                  sum={valueSum}
                  target={total}
                  format={(n) => formatPaise(n)}
                />
              ) : method === "percent" ? (
                <RunningTotal
                  label="Assigned"
                  sum={valueSum}
                  target={10_000}
                  format={(n) => `${(n / 100).toFixed(2)}%`}
                />
              ) : (
                <p className="text-xs text-muted">
                  Shares are relative: 2 and 1 means the first person pays twice
                  as much.
                </p>
              )}
              <FieldErrors messages={errorsFor("values")} />
            </div>
          ) : null}
        </fieldset>
      ) : (
        <ItemsEditor
          items={items}
          residents={residents}
          meId={meId}
          onChange={setItems}
          errors={errorsFor("items")}
          total={total}
          everyone={everyone}
        />
      )}

      <details className="rounded-2xl border border-line p-4">
        <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
          Notes (optional)
        </summary>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Anything the others should know. No card numbers or UPI PINs."
          className="mt-3 w-full rounded-xl border border-line-strong bg-surface-sunken p-3 text-base"
        />
        <FieldErrors messages={errorsFor("notes")} />
        <p className="mt-2 text-xs text-muted">
          To keep the receipt, upload it to Documents.
        </p>
      </details>

      <SharePreview result={result} nameOf={nameOf} meId={meId} />

      <FieldErrors messages={errorsFor("form")} />
      {state.status === "duplicate" && state.duplicate ? (
        <section role="alert" className="flex flex-col gap-2 rounded-2xl bg-warning-soft p-4 text-sm">
          <p>
            Looks like a duplicate of{" "}
            <Link href={`/finance/expenses/${state.duplicate.id}`} target="_blank" className="font-semibold underline">
              {state.duplicate.title}
            </Link>{" "}
            ({state.duplicate.expenseDate}): same amount, category and payer. Nothing was saved yet.
          </p>
          <button
            type="submit"
            name="notDuplicate"
            value="1"
            disabled={pending}
            className="min-h-11 rounded-xl border border-line-strong font-semibold disabled:opacity-60"
          >
            It&apos;s a different expense: save anyway
          </button>
        </section>
      ) : null}
      {attempted && !result.ok ? (
        <p role="alert" className="text-sm text-negative">
          Nothing was saved yet. Fix the highlighted fields above.
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        <button
          type="submit"
          disabled={pending}
          className="h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60"
        >
          {pending ? "Adding…" : "Add expense"}
        </button>
        <Link
          href="/finance"
          className="flex min-h-11 items-center justify-center text-sm text-muted underline"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

function FieldErrors({ messages, id }: { messages: string[]; id?: string }) {
  if (messages.length === 0) return id ? <span id={id} hidden /> : null;
  return (
    <span id={id} className="flex flex-col gap-1">
      {messages.map((m) => (
        <span key={m} role="alert" className="text-sm text-negative">
          {m}
        </span>
      ))}
    </span>
  );
}

function AmountRow({
  label,
  unit,
  value,
  onChange,
  inputMode = "decimal",
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  inputMode?: "decimal" | "numeric";
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="relative w-36">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode={inputMode}
          autoComplete="off"
          className={`${input} pr-9 text-right tabular-nums`}
        />
        <span
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
          aria-hidden="true"
        >
          {unit}
        </span>
      </span>
    </label>
  );
}

function RunningTotal({
  label,
  sum,
  target,
  format,
}: {
  label: string;
  sum: number | null;
  target: number | null;
  format: (n: number) => string;
}) {
  if (sum === null || target === null) return null;
  const left = target - sum;
  return (
    <p
      className={`text-sm tabular-nums ${left === 0 ? "text-positive" : "text-muted"}`}
      aria-live="polite"
    >
      {label}: {format(sum)} of {format(target)}
      {left === 0
        ? " ✓"
        : left > 0
          ? ` · ${format(left)} left`
          : ` · ${format(-left)} too much`}
    </p>
  );
}

function ItemsEditor({
  items,
  residents,
  meId,
  onChange,
  errors,
  total,
  everyone,
}: {
  items: ExpenseFormItem[];
  residents: FormResident[];
  meId: string;
  onChange: (items: ExpenseFormItem[]) => void;
  errors: string[];
  total: number | null;
  everyone: string[];
}) {
  const update = (i: number, patch: Partial<ExpenseFormItem>) =>
    onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const itemsSum = sumOf(
    items.map((it) => it.amount),
    parseRupees,
  );
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={`${sectionTitle} mb-2`}>Items</legend>
      {items.map((item, i) => (
        <div
          key={i}
          className="flex flex-col gap-3 rounded-2xl border border-line p-4"
        >
          <div className="flex gap-2">
            <input
              value={item.label}
              onChange={(e) => update(i, { label: e.target.value })}
              placeholder={`Item ${i + 1}`}
              aria-label={`Item ${i + 1} name`}
              maxLength={80}
              className={`${input} flex-1`}
            />
            <span className="relative w-32">
              <input
                value={item.amount}
                onChange={(e) => update(i, { amount: e.target.value })}
                inputMode="decimal"
                aria-label={`Item ${i + 1} price`}
                className={`${input} pr-8 text-right tabular-nums`}
              />
              <span
                className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
                aria-hidden="true"
              >
                ₹
              </span>
            </span>
          </div>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={`Who shares item ${i + 1}`}
          >
            {residents.map((r) => (
              <label key={r.userId} className={chip}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={item.participants.includes(r.userId)}
                  onChange={() =>
                    update(i, {
                      participants: item.participants.includes(r.userId)
                        ? item.participants.filter((x) => x !== r.userId)
                        : everyone.filter(
                            (x) =>
                              x === r.userId || item.participants.includes(x),
                          ),
                    })
                  }
                />
                {r.userId === meId ? `${r.displayName} (you)` : r.displayName}
              </label>
            ))}
          </div>
          {items.length > 1 ? (
            <button
              type="button"
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              className="min-h-11 self-start text-sm text-muted underline"
            >
              Remove item {i + 1}
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...items,
            { label: "", amount: "", participants: everyone },
          ])
        }
        className="min-h-11 self-start rounded-full border border-line-strong px-4 text-sm font-medium"
      >
        Add another item
      </button>
      {itemsSum !== null && total !== null && itemsSum !== total ? (
        <p className="text-sm text-muted">
          Items come to {formatPaise(itemsSum)}; the bill is{" "}
          {formatPaise(total)}. The{" "}
          {total > itemsSum ? "extra (tax, delivery)" : "discount"} of{" "}
          {formatPaise(Math.abs(total - itemsSum))} is shared in proportion to
          each person&apos;s items.
        </p>
      ) : null}
      <FieldErrors messages={errors} />
    </fieldset>
  );
}

function SharePreview({
  result,
  nameOf,
  meId,
}: {
  result: ReturnType<typeof buildExpenseDraft>;
  nameOf: (id: string) => string;
  meId: string;
}) {
  if (!result.ok) {
    return (
      <section className="rounded-2xl bg-surface p-4" aria-live="polite">
        <h2 className="text-sm font-medium">Each person&apos;s share</h2>
        <p className="mt-1 text-sm text-muted">
          Fill in the amount, who paid and who shares it to see the split.
        </p>
      </section>
    );
  }
  const paid = new Map(result.draft.payers.map((p) => [p.memberId, p.amount]));
  const rows = [...result.shares].map(([id, share]) => ({
    id,
    share,
    net: (paid.get(id) ?? 0) - share,
  }));
  for (const [id, amount] of paid)
    if (!result.shares.has(id)) rows.push({ id, share: 0, net: amount });
  return (
    <section className="rounded-2xl bg-surface p-4" aria-live="polite">
      <h2 className="text-sm font-medium">Each person&apos;s share</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.id} className="flex items-baseline justify-between gap-3">
            <span>
              {r.id === meId ? `${nameOf(r.id)} (you)` : nameOf(r.id)}
              <span className="block text-xs text-muted">
                {r.net > 0
                  ? `Gets back ${formatPaise(r.net)}`
                  : r.net < 0
                    ? `Owes ${formatPaise(-r.net)}`
                    : "Settled by this expense"}
              </span>
            </span>
            <span className="font-semibold tabular-nums">
              {formatPaise(r.share)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        Shares add up to exactly {formatPaise(result.total)}. Any leftover paisa
        goes to one person, chosen the same way every time.
      </p>
    </section>
  );
}
