"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ROOMS, WORLD, placeFor, skyAt, type Place, type RoomKey } from "@/domain/flat";
import { lookOf } from "@/domain/occasions/looks";
import { NAV_LABELS, PAGE_LABELS } from "@/lib/copy";
import { istToday } from "@/lib/dates";
import { SETTLE, calm, easing } from "@/lib/spring";
import { isSound, play, unlockSound } from "@/lib/sound";
import { FlatArt } from "./art";
import { useLitRooms } from "./lights";
import { useCloset, useLookArt } from "./look";
import type { LookArt } from "./looks/props";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The flat behind every signed-in screen (D-085). It lives in the layout, so moving between pages flies the
 * camera instead of redrawing: Home shows all of it, a section shows its room, a screen shows a close-up.
 * The page's own content is `.flat-main`, the next sibling, which slides over it.
 */
export function FlatStage() {
  // The path is unknown while a dynamic route is prerendered (same as the tab bar): start on a close-up of the wall.
  return (
    <Suspense fallback={<Stage path="" place={{ room: null, depth: "sub" }} />}>
      <Here />
    </Suspense>
  );
}

function Here() {
  const path = usePathname();
  return <Stage path={path} place={useMemo(() => placeFor(path), [path])} />;
}

type Cam = { x: number; y: number; l: number };
const AXES = ["x", "y", "l"] as const;

function aim({ room, depth }: Place, width: number, band: number): Cam {
  const k = Math.min(width, 480) / WORLD.w;
  if (depth === "home" || depth === "plain" || !room) return { x: (width - WORLD.w * k) / 2, y: -WORLD.top * k, l: Math.log(k) };
  const r = ROOMS[room];
  const s = (Math.min(width, 520) / r.w) * 0.86;
  const x = width / 2 - (r.x + r.w / 2) * s;
  return { x, y: depth === "hub" ? band - r.floor * s : band / 2 - r.detail * s, l: Math.log(s) };
}

const HUB: Record<RoomKey, { href: string; plain: string; fun: string }> = {
  money: { href: "/finance", ...PAGE_LABELS.finance },
  downtime: { href: "/household/movies", ...PAGE_LABELS.movies },
  food: { href: "/household/meals", ...PAGE_LABELS.meals },
  house: { href: "/household", plain: NAV_LABELS.household.plain, fun: NAV_LABELS.household.plain },
  intern: { href: "/intern", ...PAGE_LABELS.intern },
};

function istHour(): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":");
  return Number(h) + Number(m) / 60;
}

const FLAT = { href: "/", plain: "Home", fun: "The flat" };

/** Where the back link goes. Inbox and Profile open from the header, so they lead home, not to the Household list. */
function upFrom(path: string, { room, depth }: Place) {
  if (path.startsWith("/profile/")) return { href: "/profile", plain: "Profile", fun: "Profile" };
  if (depth === "hub" || path === "/profile" || path === "/inbox") return FLAT;
  return depth === "sub" && room ? HUB[room] : null;
}

function Stage({ path, place }: { path: string; place: Place }) {
  const { room, depth } = place;
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<SVGSVGElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const waiting = useLitRooms();
  const lit = useMemo(() => new Set<RoomKey>(room ? [...waiting, room] : waiting), [waiting, room]);
  const [sky, setSky] = useState(() => skyAt(23));
  // Today's festive look (D-087). The day comes from the same clock as the sky, so it changes at midnight.
  const [day, setDay] = useState("");
  const { days } = useCloset();
  const wearing = days[day] ?? null;
  const art = useLookArt(wearing?.look);
  const dress = art && wearing ? { night: !sky.day, year: Number(day.slice(0, 4)), name: wearing.name } : null;
  const wear = (layer?: LookArt["front"]) =>
    dress && layer ? (
      <g className="flat-look" data-quiet={lookOf(wearing!.look).quiet ? "" : undefined}>
        {layer(dress)}
      </g>
    ) : null;

  useEffect(() => {
    const paint = () => {
      const s = skyAt(istHour());
      setSky(s);
      setDay(istToday(new Date()));
      document.documentElement.style.setProperty("--sky", s.rgb);
    };
    paint();
    const t = setInterval(paint, 300_000);
    document.addEventListener("visibilitychange", paint);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", paint);
    };
  }, []);

  // The camera is a spring, so a second tap mid-flight turns it instead of queueing.
  const cam = useRef<{ at: Cam; v: Cam; goal: Cam; raf: number } | null>(null);
  const last = useRef<{ depth: string; top: number } | null>(null);
  useIsoLayoutEffect(() => {
    const el = stage.current!;
    const svg = world.current!;
    const main = el.parentElement!.querySelector<HTMLElement>(":scope > .flat-main");
    const band = main ? parseFloat(getComputedStyle(main).marginTop) || 0 : 0;
    const goal = aim({ room, depth }, el.clientWidth, band);
    const c = (cam.current ??= { at: { ...goal }, v: { x: 0, y: 0, l: 0 }, goal, raf: 0 });
    const draw = () => (svg.style.transform = `translate(${c.at.x}px,${c.at.y}px) scale(${Math.exp(c.at.l)})`);
    const land = () => {
      c.at = { ...c.goal };
      c.v = { x: 0, y: 0, l: 0 };
      c.raf = 0;
      draw();
    };
    c.goal = goal;
    const still = calm();
    if (still) {
      cancelAnimationFrame(c.raf);
      land();
    } else if (!c.raf) {
      draw();
      let then = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - then) / 1000)) / 2;
        then = now;
        let left = 0;
        for (let n = 0; n < 2; n++)
          for (const a of AXES) {
            c.v[a] += (78 * (c.goal[a] - c.at[a]) - 15.2 * c.v[a]) * dt;
            c.at[a] += c.v[a] * dt;
          }
        for (const a of AXES) left += (Math.abs(c.goal[a] - c.at[a]) + Math.abs(c.v[a]) * 0.05) * (a === "l" ? 200 : 1);
        if (left < 0.15) return land();
        draw();
        c.raf = requestAnimationFrame(tick);
      };
      c.raf = requestAnimationFrame(tick);
    }
    // The page slides from where the last one sat.
    const was = last.current;
    last.current = { depth, top: band };
    if (was && was.depth !== depth && depth !== "home" && depth !== "plain" && main && !still) {
      const from = was.depth === "home" ? Math.min(420, innerHeight * 0.55) : was.top - band;
      main.animate([{ transform: `translateY(${from}px)` }, { transform: "none" }], { duration: 520, easing: easing(SETTLE) });
    }
    const resize = () => {
      c.goal = aim({ room, depth }, el.clientWidth, main ? parseFloat(getComputedStyle(main).marginTop) || 0 : 0);
      if (!c.raf) land();
    };
    addEventListener("resize", resize);
    return () => removeEventListener("resize", resize);
  }, [room, depth]);
  useEffect(
    () => () => {
      if (cam.current) {
        cancelAnimationFrame(cam.current.raf);
        cam.current.raf = 0; // so a remount can start it again
      }
    },
    [],
  );

  // The Intern watches your finger, and taps are what let the phone play sounds.
  useEffect(() => {
    const look = (e: PointerEvent) => {
      const g = eyes.current;
      if (!g || calm()) return;
      const b = g.getBoundingClientRect();
      const dx = e.clientX - b.left - b.width / 2;
      const dy = e.clientY - b.top - b.height / 2;
      const m = Math.hypot(dx, dy) || 1;
      g.setAttribute("transform", `translate(${((dx / m) * 4).toFixed(1)} ${((dy / m) * 2.6).toFixed(1)})`);
    };
    const effect = (e: Event) => {
      const s = (e.target as Element | null)?.closest?.<HTMLElement>("[data-sfx]")?.dataset.sfx;
      const [name, on] = (s ?? "").split(":");
      if (isSound(name) && (on || "click") === e.type) play(name);
    };
    addEventListener("pointermove", look, { passive: true });
    addEventListener("pointerdown", look, { passive: true });
    addEventListener("pointerup", unlockSound, { passive: true });
    addEventListener("click", unlockSound, { capture: true });
    addEventListener("click", effect);
    addEventListener("change", effect);
    return () => {
      removeEventListener("pointermove", look);
      removeEventListener("pointerdown", look);
      removeEventListener("pointerup", unlockSound);
      removeEventListener("click", unlockSound, { capture: true });
      removeEventListener("click", effect);
      removeEventListener("change", effect);
    };
  }, []);

  const up = upFrom(path, place);
  return (
    <div ref={stage} className="flat-stage on-sky print:hidden" data-depth={depth} data-room={room ?? undefined}>
      <svg ref={world} className="flat-world" data-look={art ? wearing!.look : undefined} data-own-moon={art?.ownMoon && (!sky.day || art.ownMoon === "always") ? "" : undefined} viewBox={`0 0 ${WORLD.w} ${WORLD.h}`} width={WORLD.w} height={WORLD.h} aria-hidden="true" focusable="false">
        <FlatArt lit={lit} sky={sky} eyes={eyes} back={wear(art?.back)} front={wear(art?.front)} />
      </svg>
      {up ? (
        <Link href={up.href} className="flat-up press">
          <span aria-hidden="true">←</span>
          <span className="fun-only">{up.fun}</span>
          <span className="plain-only">{up.plain}</span>
        </Link>
      ) : null}
    </div>
  );
}
