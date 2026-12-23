import Link from "next/link";
import { Suspense } from "react";
import { requireMember } from "@/server/auth";
import { mcpConfig } from "@/server/mcp/config";
import { NAV_LABELS } from "@/lib/copy";
import { PageHeader } from "@/components/shell/page";

export const metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <>
      <PageHeader label={NAV_LABELS.profile} />
      <Suspense fallback={<div className="h-24 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Account />
      </Suspense>
      <Link href="/profile/food" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Food preferences and meal default <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/notifications" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Notifications <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/birthday" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Your birthday <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/install" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Install on your iPhone <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/offboarding" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Moving out <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/upi" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Get paid by UPI <span aria-hidden="true">→</span>
      </Link>
      {mcpConfig().enabled ? (
        <Link href="/profile/agents" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
          AI agents <span aria-hidden="true">→</span>
        </Link>
      ) : null}
      <Link href="/profile/display" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Display and accessibility <span aria-hidden="true">→</span>
      </Link>
      <Link href="/profile/privacy" className="flex min-h-14 items-center justify-between rounded-2xl border border-line bg-surface px-4 font-medium">
        Privacy and your data <span aria-hidden="true">→</span>
      </Link>
      <form action="/auth/sign-out" method="post">
        <button className="h-12 w-full rounded-xl border border-line-strong font-medium">Sign out</button>
      </form>
      <footer className="text-xs text-muted">An unnecessarily engineered solution to a perfectly manageable problem.</footer>
    </>
  );
}

async function Account() {
  const me = await requireMember();
  return (
    <section className="rounded-3xl border border-line bg-surface p-5">
      <p className="text-lg font-semibold">{me.displayName}</p>
      <p className="text-sm text-muted">{me.email}</p>
      <p className="mt-3 text-sm">
        Member of <span className="font-medium">{me.householdName}</span>. Same say as everyone else.
      </p>
    </section>
  );
}
