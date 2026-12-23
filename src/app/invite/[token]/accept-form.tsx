"use client";
import { useActionState } from "react";
import { acceptInvitation, type AcceptState } from "./actions";

export function AcceptForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptInvitation, { status: "idle" });
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="token" value={token} />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">What should the others call you?</span>
        <input name="displayName" required maxLength={40} autoComplete="nickname"
          className="h-12 rounded-xl border border-line-strong bg-surface-sunken px-4 text-base" />
      </label>
      <fieldset className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <legend className="sr-only">Agreements</legend>
        <label className="flex min-h-11 items-start gap-3">
          <input type="checkbox" name="membership" className="mt-1 size-5 accent-[var(--accent-text)]" />
          <span>I&apos;m joining this household voluntarily, with the same say as everyone else. I can leave without any work-related consequences.</span>
        </label>
        <label className="flex min-h-11 items-start gap-3">
          <input type="checkbox" name="privacy" className="mt-1 size-5 accent-[var(--accent-text)]" />
          <span>I&apos;ve read the privacy notice: shared records are visible to residents; my AI chats, preferences and notification settings stay private to me.</span>
        </label>
        <p className="text-sm text-muted">House rules and notifications are agreed separately, later. Nothing is assumed.</p>
      </fieldset>
      <button type="submit" disabled={pending} className="h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60">
        {pending ? "Joining…" : "Join the household"}
      </button>
      {state.status === "error" ? <p role="alert" className="text-negative">{state.message}</p> : null}
    </form>
  );
}
