"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { calm } from "@/lib/spring";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
/** What each figure last read, in memory only. The key includes the resident, so nobody sees another's old figure roll. */
const last = new Map<string, string>();
const DIGITS = "0123456789";

/** Text whose digits roll from what this screen last showed to what the server says now (D-085). Display only. */
export function RollingText({ id, text }: { id: string; text: string }) {
  const [from, setFrom] = useState<string | null>(null);
  const [go, setGo] = useState(false);
  useIsoLayoutEffect(() => {
    const old = last.get(id);
    last.set(id, text);
    if (!old || old === text || calm()) return;
     
    setFrom(old);
    let b = 0;
    const a = requestAnimationFrame(() => (b = requestAnimationFrame(() => setGo(true))));
    const done = setTimeout(() => (setFrom(null), setGo(false)), 1600);
    return () => {
      cancelAnimationFrame(a);
      cancelAnimationFrame(b);
      clearTimeout(done);
      setFrom(null);
      setGo(false);
    };
  }, [id, text]);

  if (from === null) return <span className="tabular-nums">{text}</span>;
  const pad = from.padStart(text.length).slice(-text.length);
  let n = 0;
  return (
    <span className="tabular-nums">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="roll">
        {[...text].map((c, i) => {
          if (!DIGITS.includes(c)) return <span key={i}>{c}</span>;
          const start = DIGITS.includes(pad[i]) ? Number(pad[i]) : 0;
          return (
            <span key={i} className="roll-digit">
              <span style={{ transform: `translateY(${(go ? Number(c) : start) * -10}%)`, transitionDelay: `${n++ * 35}ms` }}>
                {[...DIGITS].map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
