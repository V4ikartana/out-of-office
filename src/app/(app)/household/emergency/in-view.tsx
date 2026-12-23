"use client";
import { useEffect, useRef } from "react";

/**
 * Brings a form's result message into view once it appears. After a server action redirects, the page may
 * keep its scroll position or jump to the top depending on the route, so neither place is reliably in sight.
 */
export function InView({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return <div ref={ref}>{children}</div>;
}
