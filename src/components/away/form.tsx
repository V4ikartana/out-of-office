"use client";

import { useActionState, useState, type FormEvent } from "react";
import { MEALS } from "@/domain/meals";
import type { MealPoint } from "@/domain/away";
import { addDays } from "@/lib/dates";
import { formKey } from "@/lib/form-key";
import { addAway, changeBack } from "@/server/away-actions";
import { field, primary, quietButton } from "@/components/occasions/styles";

/** The latest answer from the server, and a key that keeps the selects right after React resets the form (D-080). */
function useSaid(action: (prev: string | null, form: FormData) => Promise<string | null>) {
  const [state, save, pending] = useActionState(async (_: { said: string | null }, form: FormData) => ({ said: await action(null, form) }), { said: null });
  return { said: state.said, save, pending, key: formKey(state) };
}

function MealSelect({ label, name, value, onChange }: { label: string; name: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm">{label}</span>
      <select name={name} required value={value} onChange={(e) => onChange(e.target.value)} className={field}>
        {MEALS.map((m) => (
          <option key={m.meal} value={m.meal}>
            {m.label}
          </option>
        ))}
      </select>
    </label>
  );
}
function DateBox({ label, name, value, min, max, onChange }: { label: string; name: string; value: string; min: string; max: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm">{label}</span>
      <input type="date" name={name} required value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} className={field} />
    </label>
  );
}
const Wrong = ({ said }: { said: string | null }) =>
  said ? (
    <p role="alert" className="text-sm text-negative">
      {said}
    </p>
  ) : null;

/** Two meals: the first one missed, and the first one back for. What was typed stays put if it can't be saved. */
export function AwayForm({ id, next }: { id: string; next: MealPoint }) {
  const { said, save, pending, key } = useSaid(addAway);
  const [v, set] = useState({ firstDate: next.date, firstMeal: next.meal as string, backDate: "", backMeal: "lunch" });
  const put = (k: keyof typeof v) => (x: string) => set((o) => ({ ...o, [k]: x }));
  return (
    <form key={key} action={save} aria-busy={pending} className="card flex flex-col gap-4 rounded-3xl p-5">
      <input type="hidden" name="id" value={id} />
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1 font-semibold">First meal you&apos;ll miss</legend>
        <DateBox label="Date" name="firstDate" value={v.firstDate} min={next.date} max={addDays(next.date, 366)} onChange={put("firstDate")} />
        <MealSelect label="Meal" name="firstMeal" value={v.firstMeal} onChange={put("firstMeal")} />
      </fieldset>
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1 font-semibold">First meal you&apos;re back for</legend>
        <DateBox label="Date" name="backDate" value={v.backDate} min={v.firstDate || next.date} max={addDays(v.firstDate || next.date, 90)} onChange={put("backDate")} />
        <MealSelect label="Meal" name="backMeal" value={v.backMeal} onChange={put("backMeal")} />
      </fieldset>
      <p className="text-sm">Your flatmates will see these dates and get one notification. No reason needed, and there&apos;s nowhere to put one.</p>
      <Wrong said={pending ? null : said} />
      <button disabled={pending} className={`${primary} press`}>
        {pending ? "Saving…" : "I'm away"}
      </button>
    </form>
  );
}

/** "I'm back" while away, or "Cancel" before it starts. */
export function BackButton({ id, away, label }: { id: string; away: boolean; label?: string }) {
  const { said, save, pending, key } = useSaid(changeBack);
  return (
    <form key={key} action={save} aria-busy={pending} className="flex flex-col gap-1">
      <input type="hidden" name="id" value={id} />
      <button name="now" value="1" disabled={pending} className={`${away ? primary : quietButton} press self-start`}>
        {label ?? (away ? "I'm back" : "Cancel this")}
      </button>
      <Wrong said={pending ? null : said} />
    </form>
  );
}

export function ChangeBack({ id, first, back, next }: { id: string; first: MealPoint; back: MealPoint; next: MealPoint }) {
  const { said, save, pending, key } = useSaid(changeBack);
  const [v, set] = useState({ date: back.date, meal: back.meal as string });
  const same = v.date === back.date && v.meal === back.meal;
  return (
    <details>
      <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold underline">Change when you&apos;re back</summary>
      <form key={key} action={save} onSubmit={(e: FormEvent) => (same ? e.preventDefault() : undefined)} aria-busy={pending} className="mt-2 flex flex-col gap-3">
        <input type="hidden" name="id" value={id} />
        <div className="grid grid-cols-2 gap-2">
          <DateBox label="Date" name="backDate" value={v.date} min={first.date > next.date ? first.date : next.date} max={addDays(first.date, 90)} onChange={(date) => set((o) => ({ ...o, date }))} />
          <MealSelect label="Meal" name="backMeal" value={v.meal} onChange={(meal) => set((o) => ({ ...o, meal }))} />
        </div>
        <Wrong said={pending ? null : said} />
        <button disabled={pending || same} className={`${quietButton} press`}>
          Save the new time
        </button>
      </form>
    </details>
  );
}
