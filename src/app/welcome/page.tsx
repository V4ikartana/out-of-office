import { AuthShell } from "@/components/brand";

export const metadata = { title: "No household yet" };

export default function WelcomePage() {
  return (
    <AuthShell title="You're signed in, but not on the payroll." subtitle="You don't belong to a household yet. Open the invitation link you received to join one.">
      <form action="/auth/sign-out" method="post">
        <button className="h-12 w-full rounded-xl border border-line-strong font-medium">Sign out</button>
      </form>
    </AuthShell>
  );
}
