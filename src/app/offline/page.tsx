import { AuthShell } from "@/components/brand";
import { OFFLINE_COPY } from "@/lib/copy";

export const metadata = { title: "Offline" };

/** Public, static fallback the service worker shows when a page can't load. Contains no personal data. */
export default function OfflinePage() {
  return (
    <AuthShell title={OFFLINE_COPY.pageTitle} subtitle={OFFLINE_COPY.pageBody}>
      {/* A full page load on purpose: it re-checks the network instead of a client-side transition. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="flex h-12 items-center justify-center rounded-xl bg-accent font-medium text-accent-ink">
        Try again
      </a>
      <p className="text-sm text-muted">{OFFLINE_COPY.joke}</p>
    </AuthShell>
  );
}
