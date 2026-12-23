import { NAV_LABELS, type Label } from "@/lib/copy";

export type NavKey = "home" | "finance" | "downtime" | "intern" | "household";

export interface NavItem {
  key: NavKey;
  href: string;
  label: Label;
  /** Path prefixes this tab owns. The longest match wins. */
  owns: string[];
}

/**
 * The five tabs (FSD §3.1, D-040). Every resident sees the same navigation: there is no admin area.
 * Profile lives behind the people button in the header.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { key: "home", href: "/", label: NAV_LABELS.home, owns: [] },
  { key: "finance", href: "/finance", label: NAV_LABELS.finance, owns: ["/finance"] },
  { key: "downtime", href: "/household/movies", label: NAV_LABELS.downtime, owns: ["/household/movies", "/household/polls"] },
  { key: "intern", href: "/intern", label: NAV_LABELS.intern, owns: ["/intern"] },
  { key: "household", href: "/household", label: NAV_LABELS.household, owns: ["/household"] },
];

/** Which tab owns a path. "/" matches only Home; otherwise the longest owned prefix wins. */
export function activeNavKey(pathname: string): NavKey | null {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (path === "/") return "home";
  let best: { key: NavKey; len: number } | null = null;
  for (const item of NAV_ITEMS)
    for (const prefix of item.owns)
      if ((path === prefix || path.startsWith(`${prefix}/`)) && prefix.length > (best?.len ?? 0)) best = { key: item.key, len: prefix.length };
  return best?.key ?? null;
}
