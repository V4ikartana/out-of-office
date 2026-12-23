"use client";

import { useActionState } from "react";
import { DIETS } from "@/domain/meals";
import type { FoodPrefs } from "@/server/household/meals";
import { saveFoodPrefs, type FoodState } from "../../household/meals/actions";

const field =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";

export function FoodPrefsForm({ prefs }: { prefs: FoodPrefs }) {
  const [state, action, pending] = useActionState<FoodState, FormData>(
    saveFoodPrefs,
    { status: "idle" },
  );
  const errors = state.status === "error" ? (state.errors ?? []) : [];
  return (
    <form
      action={action}
      className="flex flex-col gap-4 card rounded-3xl p-5"
    >
      <h2 className="font-semibold">Diet and allergies</h2>
      <p className="text-sm text-muted">
        Only you can see these. Nothing is shared unless you tick a sharing box
        below. The app never says a dish is safe for an allergy.
      </p>
      <input
        type="hidden"
        name="alreadyConsented"
        value={prefs.consented ? "1" : "0"}
      />
      <label className="flex flex-col gap-1">
        <span className="text-sm">Diet</span>
        <select name="diet" defaultValue={prefs.diet ?? ""} className={field}>
          <option value="">Prefer not to say</option>
          {DIETS.map((d) => (
            <option key={d.diet} value={d.diet}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm">Allergies (separate with commas)</span>
        <input
          name="allergies"
          defaultValue={prefs.allergies.join(", ")}
          placeholder="e.g. peanuts, shellfish"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm">Dislikes (only you see these)</span>
        <input
          name="dislikes"
          defaultValue={prefs.dislikes.join(", ")}
          className={field}
        />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Sharing</legend>
        <label className="flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            name="shareWithCookSheet"
            defaultChecked={prefs.shareWithCookSheet}
            className="mt-1 size-5"
          />
          <span>
            Put my diet and allergies on the cook sheet, without my name (with
            three of us, it&apos;s easy to guess)
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-3">
          <input
            type="checkbox"
            name="shareWithHousehold"
            defaultChecked={prefs.shareWithHousehold}
            className="mt-1 size-5"
          />
          <span>
            Show my diet and allergies to the other residents, with my name
          </span>
        </label>
      </fieldset>
      {!prefs.consented ? (
        <label className="flex min-h-11 items-start gap-3 rounded-2xl bg-accent-soft p-3 text-sm">
          <input type="checkbox" name="consent" className="mt-1 size-5" />
          <span>
            I&apos;m happy for the app to store this. It&apos;s health-related,
            so you can remove it any time from this page.
          </span>
        </label>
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
      <button
        type="submit"
        disabled={pending}
        className="h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
