import Link from "next/link";

/**
 * Small brand pieces (D-053). Residents are initials only, never photos or drawn faces (DESIGN_SYSTEM §1).
 * Tints come from the user id so they're stable, and they say nothing about the person.
 */
const TINTS = [
  "bg-accent text-accent-ink",
  "bg-gold text-accent-ink",
  "bg-[#9ad7ff] text-accent-ink",
  "bg-[#ffb3c7] text-accent-ink",
  "bg-[#c9b6ff] text-accent-ink",
];

function tintFor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

export function Avatar({ id, name, size = "size-9" }: { id: string; name: string; size?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${size} ${tintFor(id)} inline-flex shrink-0 items-center justify-center rounded-full text-xs font-bold ring-2 ring-bg`}
    >
      {initials(name)}
    </span>
  );
}

export function Pill({ children, tone = "lime" }: { children: React.ReactNode; tone?: "lime" | "gold" | "muted" | "warn" }) {
  const cls = {
    lime: "border-accent/40 bg-accent-soft text-accent-text",
    gold: "border-gold/40 bg-gold-soft text-gold",
    muted: "border-line bg-surface-sunken text-muted",
    warn: "border-warning/40 bg-warning-soft text-warning",
  }[tone];
  return <span className={`inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2.5 whitespace-nowrap py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}

/** An empty state with a picture and a line of dry humour. The action, if any, is plain. */
export function EmptyState({
  art,
  title,
  joke,
  action,
}: {
  art: React.ReactNode;
  title: string;
  joke: string;
  action?: { href: string; label: string };
}) {
  return (
    <section className="card halo flex items-center gap-4 rounded-3xl p-5">
      <div className="w-16 shrink-0">{art}</div>
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="joke text-sm text-muted">{joke}</p>
        {action ? (
          <Link
            href={action.href}
            className="press mt-3 inline-flex h-10 items-center rounded-xl border border-accent/60 px-4 text-sm font-semibold text-accent-text"
          >
            {action.label}
          </Link>
        ) : null}
      </div>
    </section>
  );
}

/** A section heading with a corporate subtitle and an optional outline action, as in the mockups. */
export function SectionHead({
  id,
  title,
  plain,
  subtitle,
  action,
}: {
  id?: string;
  title: string;
  /** Plain-language title, shown instead of `title` in plain-language mode. */
  plain?: string;
  subtitle?: string;
  action?: { href: string; label: string; icon?: React.ReactNode };
}) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 id={id} className="text-xl font-bold tracking-tight">
          {plain ? (
            <>
              <span className="fun-only">{title}</span>
              <span className="plain-only">{plain}</span>
            </>
          ) : (
            title
          )}
        </h2>
        {subtitle ? <p className={`text-sm text-muted ${plain ? "joke" : ""}`}>{subtitle}</p> : null}
      </div>
      {action ? (
        <Link
          href={action.href}
          className="press inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-accent/70 px-3 text-sm font-semibold text-accent-text"
        >
          {action.icon}
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

/** A compact empty list: a bobbing emoji, the plain fact, then a dry aside. */
export function EmptyNote({ emoji, title, joke }: { emoji: string; title: string; joke?: string }) {
  return (
    <div className="card halo flex items-center gap-4 rounded-3xl p-4">
      <span aria-hidden="true" className="bob flex size-12 shrink-0 items-center justify-center rounded-2xl bg-surface-sunken text-2xl">
        {emoji}
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        {joke ? <span className="joke block text-sm text-muted">{joke}</span> : null}
      </span>
    </div>
  );
}
