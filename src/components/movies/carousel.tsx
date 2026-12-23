"use client";

import { Children, useEffect, useRef, useState } from "react";

/** Swipeable row of cards with dots (D-057). Plain scroll-snap; the dots also work as buttons. */
export function Carousel({ children, label }: { children: React.ReactNode; label: string }) {
  const slides = Children.toArray(children);
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
      },
      { root: el, threshold: 0.6 },
    );
    for (const c of Array.from(el.children)) io.observe(c);
    return () => io.disconnect();
  }, [slides.length]);

  return (
    <section aria-roledescription="carousel" aria-label={label} className="flex flex-col gap-2">
      <div ref={track} tabIndex={0} aria-label={`${label}: scroll with the arrow keys`} className="-mx-4 flex rounded-3xl focus-visible:outline-2 focus-visible:outline-focus snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-4 pb-1 [scrollbar-width:none]">
        {slides.map((s, i) => (
          <div key={i} data-i={i} aria-roledescription="slide" aria-label={`${i + 1} of ${slides.length}`} className="w-full shrink-0 snap-center">
            {s}
          </div>
        ))}
      </div>
      {slides.length > 1 ? (
        <div className="flex justify-center gap-1">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Show card ${i + 1}`}
              aria-current={i === active}
              onClick={() => (track.current?.children[i] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest", inline: "center" })}
              className="grid size-6 place-items-center"
            >
              <span className={`block h-2 rounded-full transition-all ${i === active ? "w-5 bg-accent" : "w-2 bg-line-strong"}`} />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
