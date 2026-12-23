"use client";

import { useActionState, useState } from "react";
import { voteOnRent, withdrawRent, type SimpleState } from "../../actions";
import { inputClass, primaryButton, secondaryButton } from "../../ui";

/** Approve or reject the exact version on screen (bound to its payload hash). A vote can change while open. */
export function VoteForm({
  allocationId,
  payloadHash,
  current,
}: {
  allocationId: string;
  payloadHash: string;
  current: "approve" | "reject" | null;
}) {
  const [state, action, pending] = useActionState<SimpleState, FormData>(
    voteOnRent,
    { status: "idle" },
  );
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState("");

  return (
    <div className="flex flex-col gap-3">
      {!rejecting ? (
        <div className="grid grid-cols-2 gap-3">
          <form action={action}>
            <input type="hidden" name="allocationId" value={allocationId} />
            <input type="hidden" name="payloadHash" value={payloadHash} />
            <input type="hidden" name="response" value="approve" />
            <input type="hidden" name="comment" value="" />
            <button
              type="submit"
              disabled={pending || current === "approve"}
              className={`${primaryButton} w-full`}
            >
              {current === "approve"
                ? "You agreed"
                : pending
                  ? "Saving…"
                  : "I agree"}
            </button>
          </form>
          <button
            type="button"
            className={secondaryButton}
            onClick={() => setRejecting(true)}
            disabled={pending}
          >
            {current === "reject" ? "You said no" : "I don't agree"}
          </button>
        </div>
      ) : (
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="allocationId" value={allocationId} />
          <input type="hidden" name="payloadHash" value={payloadHash} />
          <input type="hidden" name="response" value="reject" />
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">What would you change?</span>
            <textarea
              name="comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              maxLength={500}
              className={`${inputClass} h-auto py-3`}
            />
            <span className="text-xs text-muted">
              One &quot;no&quot; closes this proposal. Anyone can then propose a
              new one.
            </span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <button type="submit" disabled={pending} className={primaryButton}>
              {pending ? "Saving…" : "Say no"}
            </button>
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setRejecting(false)}
            >
              Back
            </button>
          </div>
        </form>
      )}
      {state.status === "error" ? (
        <p role="alert" className="text-sm text-negative">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}

export function WithdrawForm({ allocationId }: { allocationId: string }) {
  const [state, action, pending] = useActionState<SimpleState, FormData>(
    withdrawRent,
    { status: "idle" },
  );
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        className="min-h-11 text-sm text-muted underline"
        onClick={() => setConfirming(true)}
      >
        Withdraw this proposal
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="allocationId" value={allocationId} />
      <span className="text-sm">
        Withdraw it? The current rent stays as it is.
      </span>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 text-sm font-semibold underline"
      >
        {pending ? "Withdrawing…" : "Yes, withdraw"}
      </button>
      <button
        type="button"
        className="min-h-11 text-sm text-muted underline"
        onClick={() => setConfirming(false)}
      >
        Keep it open
      </button>
      {state.status === "error" ? (
        <span role="alert" className="w-full text-sm text-negative">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
