import { CouchScene } from "@/components/fun/art";
import { markPaths } from "@/lib/brand-mark";
/** The OOO mark: an open door with an arrow heading out (D-041). Decorative. */
export function DoorMark({ size = 40, burst = true }: { size?: number; burst?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: markPaths({ lime: "var(--accent)", cut: "var(--bg)", burst }) }}
    />
  );
}

/** "out of office." in the display face, the full stop in lime. */
export function Wordmark({ className = "text-lg" }: { className?: string }) {
  return (
    <span className={`font-display font-bold tracking-tight ${className}`}>
      out of office<span className="text-accent-text">.</span>
    </span>
  );
}

export function AuthShell({ children, title, subtitle }: { children: React.ReactNode; title: string; subtitle?: string }) {
  return (
    <main className="stagger mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-6 py-[max(2rem,env(safe-area-inset-top))]">
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <DoorMark />
          <Wordmark className="text-2xl" />
        </div>
        <CouchScene className="pop-in my-2 w-56 self-center" />
        <h1 className="text-3xl font-semibold leading-tight">{title}</h1>
        {subtitle ? <p className="text-muted">{subtitle}</p> : null}
      </header>
      {children}
      <footer className="text-xs text-muted">An unnecessarily engineered solution to a perfectly manageable problem.</footer>
    </main>
  );
}
