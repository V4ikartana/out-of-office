import type { Label } from "@/lib/copy";

/** Page title: the humorous label is a quiet line above the plain one, which is the heading. */
export function PageHeader({ label, children }: { label: Label; children?: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-1">
      {label.fun ? <p className="fun-only text-sm text-muted">{label.fun}</p> : null}
      <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance">{label.plain}</h1>
      {children}
    </header>
  );
}

/** Title for a room (D-040, D-085): the brand name large, the plain word above it. The drawing is the picture. */
export function HeroHeader({ label, tagline, children }: { label: Required<Label>; tagline?: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <p className="fun-only -mb-1 text-sm text-muted">{label.plain}</p>
      <h1 className="text-4xl leading-[1.05] font-bold tracking-tight">
        <span className="fun-only">{label.fun}</span>
        <span className="plain-only">{label.plain}</span>
      </h1>
      {tagline ? <p className="joke text-muted">{tagline}</p> : null}
      {children}
    </header>
  );
}

/** A card section heading in the brand voice: icon, title, optional subtitle and "open" link. */
export function CardHeading({ icon, title, subtitle, href }: { icon?: React.ReactNode; title: string; subtitle?: string; href?: string }) {
  return (
    <div className="flex items-start gap-3">
      {icon ? <span className="mt-0.5 text-accent-text">{icon}</span> : null}
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold leading-tight">{title}</h2>
        {subtitle ? <p className="text-sm text-muted">{subtitle}</p> : null}
      </div>
      {href ? (
        <span aria-hidden="true" className="text-muted">
          ›
        </span>
      ) : null}
    </div>
  );
}

/**
 * Honest placeholder for a screen that is not built yet (CONTRIBUTING.md "Truthful status").
 * Names what will live here and which plan slice brings it, instead of faking data.
 */
export function NotBuiltYet({ what, slice }: { what: string[]; slice: string }) {
  return (
    <section className="card halo rounded-3xl border-dashed p-5" aria-labelledby="nby-title">
      <span aria-hidden="true" className="bob mb-2 block w-fit text-3xl">🚧</span>
      <h2 id="nby-title" className="font-semibold">
        Not built yet
      </h2>
      <p className="mt-1 text-sm text-muted">Planned for {slice}. Nothing on this screen works yet, so nothing here pretends to.</p>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
        {what.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </section>
  );
}
