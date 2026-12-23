"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BOUNCE, calm, easing } from "@/lib/spring";
import { play, unlockSound } from "@/lib/sound";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export interface ReceiptLine {
  userId: string;
  name: string;
  amount: string;
}

/**
 * The receipt that prints after an expense is saved (D-085), then tears into everyone's share. Only a flourish:
 * the expense is already posted and the same figures are in the split table below, so it can be ignored. It
 * shows once per expense, and not at all with reduced motion.
 */
export function Receipt({ id, title, total, lines }: { id: string; title: string; total: string; lines: ReceiptLine[] }) {
  const [shown, setShown] = useState(false);
  const [ready, setReady] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const torn = useRef(false);
  const drag = useRef<number | null>(null);
  const pulled = useRef(0);

  useIsoLayoutEffect(() => {
    const key = `ooo-printed:${id}`;
    try {
      if (calm() || sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      return; // storage blocked: without a memory it would reprint on every visit
    }
     
    setShown(true);
  }, [id]);

  useIsoLayoutEffect(() => {
    const rc = paper.current;
    if (!shown || !rc) return;
    // One line at a time, like a small till printer.
    const N = 9;
    const frames: Keyframe[] = [];
    for (let i = 0; i <= N; i++) {
      const transform = `translateY(${-100 * (1 - i / N)}%)`;
      frames.push({ transform, offset: i / N });
      if (i < N) frames.push({ transform, offset: (i + 0.45) / N });
    }
    play("print");
    const a = rc.animate(frames, { duration: 1150, easing: "linear" });
    a.finished.then(() => setReady(true)).catch(() => {});
    return () => a.cancel();
  }, [shown]);

  if (!shown) return null;

  const put = (y: number) => {
    pulled.current = y;
    if (paper.current) paper.current.style.transform = y ? `translateY(${y}px) rotate(${y * 0.03}deg)` : "";
  };

  async function tear() {
    const rc = paper.current;
    const root = box.current;
    if (torn.current || !ready || !rc || !root) return;
    torn.current = true;
    unlockSound();
    play("tear");
    const r = rc.getBoundingClientRect();
    const b = root.getBoundingClientRect();
    const w = r.width / lines.length;
    const mid = (lines.length - 1) / 2;
    const strips = lines.map((l, k) => {
      const s = document.createElement("div");
      s.className = "receipt-strip";
      s.setAttribute("aria-hidden", "true");
      s.style.cssText = `left:${r.left - b.left + k * w}px;top:${r.top - b.top}px;width:${w - 3}px;height:${r.height}px`;
      s.textContent = l.amount;
      root.append(s);
      const row = document.querySelector(`[data-share="${CSS.escape(l.userId)}"]`)?.getBoundingClientRect();
      const dx = row ? row.left + row.width / 2 - (r.left + k * w + w / 2) : 0;
      const dy = row ? row.top + row.height / 2 - (r.top + r.height / 2) : 240;
      return s
        .animate(
          [
            { transform: "none", easing: "cubic-bezier(.2,.8,.3,1)" },
            { transform: `translate(${(k - mid) * 26}px,-14px) rotate(${(k - mid) * 16}deg)`, offset: 0.38, easing: "cubic-bezier(.6,0,.8,.4)" },
            { transform: `translate(${dx}px,${dy}px) rotate(${(k - mid) * 40}deg) scale(.22,.1)`, opacity: 0.9 },
          ],
          { duration: 820, delay: k * 110, fill: "both" },
        )
        .finished.catch(() => undefined);
    });
    rc.style.visibility = "hidden";
    await Promise.all(strips);
    await root.animate([{ height: `${root.offsetHeight}px` }, { height: "0px", marginBottom: "-24px" }], { duration: 260, easing: "ease-out", fill: "forwards" }).finished.catch(() => undefined);
    setShown(false);
  }

  return (
    <div ref={box} className="receipt">
      <div className="receipt-slot" aria-hidden="true" />
      <div className="receipt-feed">
        <div
          ref={paper}
          aria-hidden="true"
          className="receipt-paper"
          onPointerDown={(e) => {
            if (!ready) return;
            drag.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current === null || torn.current) return;
            const d = Math.max(0, e.clientY - drag.current);
            put(26 * Math.log1p(d / 22)); // paper resists, more the further you pull
            if (d > 105) {
              drag.current = null;
              void tear();
            }
          }}
          onPointerUp={() => {
            if (drag.current === null || torn.current) return;
            drag.current = null;
            const y = pulled.current;
            put(0);
            paper.current?.animate([{ transform: `translateY(${y}px) rotate(${y * 0.03}deg)` }, { transform: "none" }], { duration: 500, easing: easing(BOUNCE) });
          }}
          onPointerCancel={() => {
            drag.current = null;
            if (!torn.current) put(0);
          }}
        >
          <p>OUT OF OFFICE</p>
          <hr />
          <p>{title}</p>
          {lines.map((l) => (
            <p key={l.userId} className="receipt-row">
              <span>{l.name}</span>
              <span>{l.amount}</span>
            </p>
          ))}
          <hr />
          <p className="receipt-row receipt-total">
            <span>Total</span>
            <span>{total}</span>
          </p>
        </div>
      </div>
      <button type="button" onClick={() => void tear()} disabled={!ready} className="press h-12 w-full rounded-xl bg-accent font-semibold text-accent-ink">
        Pull the receipt, or tap to tear
      </button>
    </div>
  );
}
