"use client";

import { useFormStatus } from "react-dom";
import {
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/app/(app)/finance/rent/ui";

function Send() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={primaryButton}>
      {pending ? "Thinking…" : "Send"}
    </button>
  );
}

export function Composer({
  action,
}: {
  action: (form: FormData) => Promise<void>;
}) {
  return (
    <form action={action} className="flex flex-col gap-2">
      <label className="sr-only" htmlFor="intern-text">
        Message to the Intern
      </label>
      <textarea
        id="intern-text"
        name="text"
        required
        maxLength={1000}
        rows={2}
        placeholder="e.g. add 2 kg onions to the list, or 3 friends coming Saturday 7 pm"
        className={`${inputClass} h-auto py-3`}
      />
      <Send />
    </form>
  );
}

/** Disables itself while the confirmation runs, so a double tap sends once (the server guarantees it anyway). */
export function PendingButton({
  label,
  busy,
  tone = "primary",
}: {
  label: string;
  busy: string;
  tone?: "primary" | "secondary";
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={`${tone === "primary" ? primaryButton : secondaryButton} w-full`}
    >
      {pending ? busy : label}
    </button>
  );
}
