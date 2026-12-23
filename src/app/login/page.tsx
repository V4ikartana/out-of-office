import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/brand";
import { safeNextPath } from "@/lib/safe-redirect";
import { InstalledAppNote } from "./installed-app-note";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  link: "That sign-in link has expired or was already used. Ask for a fresh one.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthShell title="Back to the office. Sorry, home." subtitle="Unfortunately, still with the same people.">
      <Suspense fallback={<div className="h-40" />}>
        <LoginBody searchParams={searchParams} />
      </Suspense>
      <p className="text-sm text-muted">Invite-only. No hierarchy. No appraisals. No timesheets. Just bills.</p>
    </AuthShell>
  );
}

async function LoginBody({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : null);
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  return (
    <>
      {error ? <p role="alert" className="rounded-xl bg-warning-soft p-3 text-warning">{error}</p> : null}
      <LoginForm next={next} />
      <InstalledAppNote />
    </>
  );
}
