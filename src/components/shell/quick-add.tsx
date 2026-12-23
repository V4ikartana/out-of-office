"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef } from "react";
import { QUICK_ADD_LABELS } from "@/lib/copy";
import { BasketIcon, GuestIcon, LuggageIcon, PlateIcon, PlusIcon, ReceiptIcon } from "./icons";

const TILES = [
  { key: "expense", Icon: ReceiptIcon, label: QUICK_ADD_LABELS.expense, href: "/finance/expenses/new" },
  { key: "grocery", Icon: BasketIcon, label: QUICK_ADD_LABELS.grocery, href: "/household/groceries" },
  { key: "guest", Icon: GuestIcon, label: QUICK_ADD_LABELS.guest, href: "/household/guests/new" },
  { key: "meal", Icon: PlateIcon, label: QUICK_ADD_LABELS.meal, href: "/household/meals" },
  { key: "away", Icon: LuggageIcon, label: QUICK_ADD_LABELS.away, href: "/household/away" },
] as const;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * Quick-add "+" (DESIGN_SYSTEM §7.2). A native <dialog>: focus is trapped, Esc closes, focus returns to the button.
 * The choices spring up out of the button (D-085).
 */
export function QuickAdd() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const open = useCallback(() => dialogRef.current?.showModal(), []);
  const close = useCallback(() => dialogRef.current?.close(), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key.toLowerCase() === "n" && !dialogRef.current?.open) {
        e.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-haspopup="dialog"
        aria-label="Quick add"
        className="fixed right-4 bottom-[calc(72px+max(8px,env(safe-area-inset-bottom)))] z-30 flex size-14 items-center justify-center rounded-full glow-accent bg-accent text-accent-ink transition-transform lg:right-8 lg:bottom-8"
      >
        <PlusIcon />
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="quick-add-title"
        onClick={(e) => {
          if (e.target === dialogRef.current) close(); // tap on the backdrop
        }}
        className="fan"
      >
        <h2 id="quick-add-title" className="sr-only">
          Quick add
        </h2>
        <ul>
          {TILES.map(({ key, Icon, label, href }) => (
            <li key={key}>
              <Link href={href} onClick={close}>
                <Icon className="size-6 shrink-0" />
                <span>
                  <span className="block font-semibold">{label.plain}</span>
                  <span className="joke block text-xs">{label.fun}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <button type="button" onClick={close} aria-label="Close quick add" className="fan-close">
          <PlusIcon />
        </button>
      </dialog>
    </>
  );
}
