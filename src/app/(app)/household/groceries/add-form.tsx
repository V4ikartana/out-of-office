"use client";
import { formKey } from "@/lib/form-key";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  GROCERY_CATEGORIES,
  GROCERY_UNITS,
  buildGroceryItem,
} from "@/domain/groceries";
import { addGrocery, type AddGroceryState } from "./actions";

const input =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

/** Quick-add bar at the top of the list (FSD §6.2), with the "already on the list" prompt. */
export function AddGroceryForm() {
  const [state, action, pending] = useActionState<AddGroceryState, FormData>(
    addGrocery,
    { status: "idle" },
  );
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("pcs");
  const [category, setCategory] = useState("other");
  const [isPrivate, setPrivate] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const [lastAdded, setLastAdded] = useState<number | undefined>(undefined);

  // Clear the bar after each successful add so the next item can be typed straight away
  // (state adjusted during render, React's recommended alternative to an effect).
  if (state.status === "added" && state.addedAt !== lastAdded) {
    setLastAdded(state.addedAt);
    setName("");
    setQuantity("");
    setAttempted(false);
  }
  useEffect(() => {
    if (state.status === "added") nameRef.current?.focus();
  }, [state]);

  const result = buildGroceryItem({
    name,
    quantity,
    unit,
    category,
    note: "",
    private: isPrivate,
  });
  const serverErrors = state.status === "error" ? (state.errors ?? []) : [];
  const errors = attempted
    ? [...(result.ok ? [] : result.errors), ...serverErrors]
    : serverErrors;
  const showDuplicate = state.status === "duplicate" && state.duplicate;

  return (
    <form
      key={formKey(state)} action={action}
      onSubmit={(e) => {
        setAttempted(true);
        if (!result.ok) e.preventDefault();
      }}
      noValidate
      className="flex flex-col gap-3 card rounded-3xl p-4"
    >
      <div className="flex gap-2">
        <label className="flex-1">
          <span className="sr-only">Item</span>
          <input
            ref={nameRef}
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder="Add an item, e.g. milk"
            autoComplete="off"
            className={input}
          />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="h-12 rounded-xl bg-accent px-5 font-semibold text-accent-ink disabled:opacity-60"
        >
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <details className="text-sm">
        <summary className="min-h-11 cursor-pointer content-center text-muted">
          Quantity, section, private
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Quantity</span>
            <input
              name="quantity"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              inputMode="decimal"
              placeholder="1"
              className={input}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted">Unit</span>
            <select
              name="unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className={input}
            >
              {GROCERY_UNITS.map((u) => (
                <option key={u.unit} value={u.unit}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="text-xs text-muted">Section</span>
            <select
              name="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={input}
            >
              {GROCERY_CATEGORIES.map((c) => (
                <option key={c.category} value={c.category}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              name="private"
              checked={isPrivate}
              onChange={(e) => setPrivate(e.target.checked)}
              className="size-5"
            />
            <span>Only on my list (the others don&apos;t see it)</span>
          </label>
        </div>
      </details>
      {showDuplicate ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-2xl bg-warning-soft p-3 text-sm"
        >
          <p>Already on the list: {state.duplicate!.label}.</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              name="mergeInto"
              value={state.duplicate!.id}
              className="min-h-11 font-semibold underline"
            >
              Add {quantity.trim() || "1"} more to it
            </button>
            <button
              type="submit"
              name="keepSeparate"
              value="1"
              className="min-h-11 underline"
            >
              Keep separate
            </button>
          </div>
        </div>
      ) : null}
      {errors.map((e) => (
        <p
          key={e.field + e.message}
          role="alert"
          className="text-sm text-negative"
        >
          {e.message}
        </p>
      ))}
    </form>
  );
}
