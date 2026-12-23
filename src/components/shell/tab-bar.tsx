"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { displayLabel } from "@/lib/copy";
import { DoorMark, Wordmark } from "@/components/brand";
import { BellIcon, NAV_ICONS, PeopleIcon } from "./icons";
import { NAV_ITEMS, activeNavKey } from "./nav";

/**
 * Primary navigation (DESIGN_SYSTEM §7.1 / §7.3): a bottom tab bar on phones,
 * a left side rail from 1024px. Labels are always visible, never icon-only.
 */
export function TabBar() {
  // The path is unknown while a dynamic route (e.g. /finance/expenses/[id]) is prerendered:
  // the static shell shows the bar with no tab highlighted, then the active tab streams in.
  return (
    <Suspense fallback={<TabBarView active={null} />}>
      <ActiveTabBar />
    </Suspense>
  );
}

function ActiveTabBar() {
  return <TabBarView active={activeNavKey(usePathname())} />;
}

function TabBarView({ active }: { active: ReturnType<typeof activeNavKey> }) {
  const index = NAV_ITEMS.findIndex((i) => i.key === active);
  // Remember the last tab so the beam knows which edge leads, and stays put on pages no tab owns.
  const [{ at, back }, setBeam] = useState({ at: Math.max(0, index), back: false });
  if (index >= 0 && index !== at) setBeam({ at: index, back: index < at });
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/90 pb-[max(8px,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur-xl backdrop-saturate-150 supports-[not(backdrop-filter:blur(1px))]:bg-surface lg:inset-y-0 lg:right-auto lg:w-60 lg:border-r lg:border-t-0 lg:p-4"
    >
      <Link href="/" className="mb-8 hidden items-center gap-3 px-2 pt-2 lg:flex" aria-label="OOO home">
        <DoorMark size={32} />
        <Wordmark className="text-lg" />
      </Link>
      <ul className="relative mx-auto flex max-w-xl justify-around lg:flex-col lg:gap-1">
        <li aria-hidden="true" className="tab-beam lg:hidden" data-off={index < 0 ? "" : undefined} data-back={back ? "" : undefined} style={{ left: `${at * 20 + 5}%`, right: `${(4 - at) * 20 + 5}%` }} />
        {NAV_ITEMS.map((item) => {
          const Icon = NAV_ICONS[item.key];
          const isActive = active === item.key;
          const text = displayLabel(item.label);
          return (
            <li key={item.key} className="flex-1 lg:flex-none">
              <Link
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                title={item.label.fun ? `${item.label.plain} (${item.label.fun})` : undefined}
                className="group mx-0.5 flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl border border-transparent px-0.5 pt-1.5 pb-1 text-[10.5px] font-medium tracking-tight whitespace-nowrap text-muted aria-[current=page]:text-accent-text lg:aria-[current=page]:border-accent/30 lg:aria-[current=page]:bg-accent-soft lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm"
              >
                <span className="flex h-7 items-center justify-center tab-icon">
                  <Icon />
                </span>
                <span className="max-w-full truncate">
                  <span className="fun-only">{text}</span>
                  <span className="plain-only">{item.label.plain}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {/* On wide screens the header is hidden, so the rail carries the inbox and profile. */}
      <div className="mt-6 hidden flex-col gap-1 border-t border-line pt-4 lg:flex">
        <Link href="/inbox" className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm text-muted">
          <BellIcon /> Inbox
        </Link>
        <Link href="/profile" className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm text-muted">
          <PeopleIcon /> Profile
        </Link>
      </div>
    </nav>
  );
}
