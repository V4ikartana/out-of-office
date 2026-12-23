import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/brand";
import { currentUser } from "@/server/auth";
import { LoginForm } from "@/app/login/login-form";
import { AcceptForm } from "./accept-form";

export const metadata: Metadata = { title: "Invitation" };

export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <AuthShell title="You've been invited." subtitle="Same say as everyone else. That's the whole org chart.">
      <Suspense fallback={<div className="h-48" />}>
        <InviteBody params={params} />
      </Suspense>
    </AuthShell>
  );
}

async function InviteBody({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  const { token } = await params;
  const user = await currentUser();
  if (!user) {
    return (
      <>
        <p className="text-muted">First, prove you&apos;re you: sign in with the email the invitation was sent to.</p>
        <LoginForm next={`/invite/${encodeURIComponent(token)}`} />
      </>
    );
  }
  return (
    <>
      <p className="text-muted">Signed in as {user.email ?? "you"}.</p>
      <AcceptForm token={token} />
    </>
  );
}
