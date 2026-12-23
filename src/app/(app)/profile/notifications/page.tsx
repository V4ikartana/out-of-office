import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { requireMember } from "@/server/auth";
import { PUSH_CATEGORIES } from "@/domain/notifications/push";
import { pushConfig } from "@/server/push";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { savePushPreferences } from "./actions";
import { PushToggle } from "./push-toggle";

export const metadata = { title: "Notifications" };

export default function NotificationsPage({ searchParams }: PageProps<"/profile/notifications">) {
  return (
    <>
      <PageHeader
        label={{ plain: "Notifications", fun: "Communication preferences" }}
      >
        <p className="text-muted">
          Everything arrives in your OOO inbox. Phone notifications are an
          optional extra, per phone.
        </p>
      </PageHeader>
      <Suspense
        fallback={
          <div
            className="h-40 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Settings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Settings({ searchParams }: { searchParams: PageProps<"/profile/notifications">["searchParams"] }) {
  const me = await requireMember();
  const sp = await searchParams;
  const push = pushConfig();
  const supabase = await createSupabaseServerClient();
  const [{ data: settings }, { data: prefs }] = await Promise.all([
    supabase.from("notification_settings").select("digest").eq("user_id", me.userId).maybeSingle(),
    supabase.from("notification_preferences").select("category, push_enabled").eq("household_id", me.householdId),
  ]);
  // No saved row yet means the household default: digest on (D-050).
  const digest = settings ? settings.digest : true;
  const off = new Set((prefs ?? []).filter((p) => !p.push_enabled).map((p) => p.category));
  const notice =
    sp.saved === "1" ? "Saved." : sp.error === "save" ? "That didn't save. Please try again." : null;
  return (
    <>
      <section className="flex flex-col gap-3 card rounded-3xl p-5">
        <h2 className="font-semibold">Phone notifications</h2>
        {push.enabled && push.publicKey ? (
          <PushToggle userId={me.userId} publicKey={push.publicKey} />
        ) : (
          <p className="text-sm text-muted">
            Not switched on for this household yet. Until then, you&apos;ll find
            everything in your{" "}
            <Link href="/inbox" className="underline">
              inbox
            </Link>
            .
          </p>
        )}
      </section>
      <form action={savePushPreferences} className="flex flex-col gap-4 card rounded-3xl p-5">
        <h2 className="font-semibold">What buzzes your phone</h2>
        {notice ? <p role="status" className="rounded-xl bg-surface-sunken p-3 text-sm">{notice}</p> : null}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm text-muted">Straight away, day or night</legend>
          {PUSH_CATEGORIES.map((c) => (
            <label key={c.id} className="flex min-h-11 items-center gap-3">
              <input type="checkbox" name={`cat_${c.id}`} defaultChecked={!off.has(c.id)} className="size-5" />
              {c.label}
            </label>
          ))}
          <p className="text-sm text-muted">Urgent repairs always come through, even if everything here is off.</p>
        </fieldset>
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" name="digest" defaultChecked={digest} className="size-5" />
          One evening round-up at 8 pm for everything else
        </label>
        <p className="text-sm text-muted">
          Your inbox always gets everything straight away. These settings are yours alone: nobody else can see them.
        </p>
        <button type="submit" className="h-12 rounded-xl bg-accent font-semibold text-accent-ink">
          Save
        </button>
      </form>
    </>
  );
}
