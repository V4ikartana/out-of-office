"use client";

import { useActionState, useState } from "react";
import { ShareButton } from "@/components/share-button";
import { createInviteLink, type InviteLinkState } from "./actions";

/** Shows a fresh invite link once (D-046). Nothing is sent: residents share it themselves. */
export function InviteLink({ proposalId, hasLink }: { proposalId: string; hasLink: boolean }) {
  const [state, action, pending] = useActionState<InviteLinkState, FormData>(createInviteLink, { status: "idle" });
  const [copied, setCopied] = useState(false);
  if (state.status === "ready" && state.link) {
    return (
      <div className="flex flex-col gap-2 rounded-2xl bg-accent-soft p-3 text-sm">
        <p>
          Link for {state.email}. It works once, for that email only, for 7 days. It won&apos;t be shown again: share it now.
        </p>
        <code className="break-all rounded-xl bg-surface-sunken p-2 text-xs">{state.link}</code>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="min-h-11 rounded-xl border border-line-strong px-4 font-semibold"
            onClick={async () => {
              await navigator.clipboard.writeText(state.link!);
              setCopied(true);
            }}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
          <ShareButton text={`You're invited to join our flat on OUT OF OFFICE. Sign in with ${state.email}: ${state.link}`} label="Share" />
        </div>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="proposalId" value={proposalId} />
      {state.status === "error" ? (
        <p role="status" className="rounded-2xl bg-warning-soft p-3 text-sm">
          {state.message}
        </p>
      ) : null}
      <button disabled={pending} className="min-h-11 rounded-xl border border-line-strong px-4 font-semibold disabled:opacity-60">
        {pending ? "Creating…" : hasLink ? "Create a new link (the old one stops working)" : "Create invite link"}
      </button>
    </form>
  );
}
