"use client";

import { useState } from "react";

/**
 * Share or print the cook sheet. Sharing opens the phone's own share sheet (WhatsApp included)
 * with plain text; nothing is sent by the app itself (FSD §7.3).
 */
export function ShareButtons({ text }: { text: string }) {
  const [status, setStatus] = useState<string | null>(null);
  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // Cancelled, or not allowed here: fall back to copying.
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied. Paste it into a chat with the cook.");
    } catch {
      setStatus("Couldn't share or copy on this device. Use Print instead.");
    }
  }
  return (
    <div className="flex flex-col gap-2 print:hidden">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={share}
          className="h-12 flex-1 rounded-xl bg-accent font-semibold text-accent-ink"
        >
          Share
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="h-12 flex-1 rounded-xl border border-line-strong font-semibold"
        >
          Print
        </button>
      </div>
      {status ? (
        <p role="status" className="text-sm text-muted">
          {status}
        </p>
      ) : null}
    </div>
  );
}
