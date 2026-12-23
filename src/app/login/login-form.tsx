"use client";
import { useActionState } from "react";
import { requestMagicLink, verifySignInCode, type LoginState } from "./actions";

const field = "h-12 rounded-xl border border-line-strong bg-surface-sunken px-4 text-base";
const primary = "h-12 rounded-xl bg-accent font-semibold text-accent-ink disabled:opacity-60";

export function LoginForm({ next }: { next: string }) {
  const [sent, request, requesting] = useActionState<LoginState, FormData>(requestMagicLink, { status: "idle" });
  const [checked, verify, verifying] = useActionState<LoginState, FormData>(verifySignInCode, { status: "idle" });
  const state = checked.status !== "idle" ? checked : sent;
  const email = state.email ?? sent.email;

  if (sent.status === "sent" && email) {
    return (
      <form action={verify} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="email" value={email} />
        <p className="text-sm text-muted">Code sent to {email}.</p>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Sign-in code</span>
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 -]*"
            maxLength={14}
            required
            autoFocus
            className={`${field} tracking-widest`}
            placeholder="123456"
          />
        </label>
        <button type="submit" disabled={verifying} className={primary}>
          {verifying ? "Checking…" : "Sign in"}
        </button>
        <p role="status" aria-live="polite" className="text-muted">
          {state.message}
        </p>
        <a href={`/login?next=${encodeURIComponent(next)}`} className="text-sm underline">
          Use a different email or get a new code
        </a>
      </form>
    );
  }

  return (
    <form action={request} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Personal email</span>
        <input
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          className={field}
          placeholder="you@example.com"
        />
      </label>
      <button type="submit" disabled={requesting} className={primary}>
        {requesting ? "Sending…" : "Email me a sign-in code"}
      </button>
      <p role="status" aria-live="polite" className={sent.status === "error" ? "text-negative" : "text-muted"}>
        {sent.message}
      </p>
    </form>
  );
}
