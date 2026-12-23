"use client";

import { useState } from "react";

/**
 * "Share to WhatsApp" (NOTIFICATION_DESIGN §4.1). Opens the phone's share sheet, or WhatsApp's own
 * chooser, with plain text. The app never sends anything and can't tell whether it was sent.
 */
export function ShareButton({
  text,
  label = "Share to WhatsApp",
}: {
  text: string;
  label?: string;
}) {
  const [note, setNote] = useState<string | null>(null);
  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text });
        setNote("Shared? We can't check: WhatsApp doesn't tell us.");
        return;
      } catch {
        return; // cancelled
      }
    }
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer",
    );
    setNote("Shared? We can't check: WhatsApp doesn't tell us.");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNote("Copied.");
    } catch {
      setNote("Couldn't copy on this device.");
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={share}
          className="h-12 flex-1 rounded-xl border border-line-strong font-semibold"
        >
          {label}
        </button>
        <button
          type="button"
          onClick={copy}
          className="h-12 rounded-xl border border-line-strong px-4"
        >
          Copy text
        </button>
      </div>
      {note ? (
        <p role="status" className="text-xs text-muted">
          {note}
        </p>
      ) : null}
    </div>
  );
}
