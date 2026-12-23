import { AuthShell } from "@/components/brand";

export const metadata = { title: "Not configured" };

/** Honest state when Supabase env vars are missing — we never fake a working backend. */
export default function NotConfigured() {
  return (
    <AuthShell title="Backend not configured." subtitle="This environment has no Supabase URL or publishable key. Set them in .env.local (see .env.example) and restart.">
      <p className="text-sm text-muted">Schema drift is one thing. No schema at all is another.</p>
    </AuthShell>
  );
}
