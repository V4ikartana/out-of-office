import { Suspense } from "react";
import { requireMember } from "@/server/auth";
import Link from "next/link";
import { SetLook } from "@/components/flat/look";
import { FlatStage } from "@/components/flat/stage";
import { DoorMark, Wordmark } from "@/components/brand";
import { BellIcon, PeopleIcon } from "@/components/shell/icons";
import { unreadCount } from "@/server/notifications";
import { OfflineBanner } from "@/components/shell/offline-banner";
import { QuickAdd } from "@/components/shell/quick-add";
import { PhoneKeeper } from "@/components/shell/phone-keeper";
import { TabBar } from "@/components/shell/tab-bar";
import { pushConfig } from "@/server/push/config";
import { wardrobe } from "@/server/occasions";

/**
 * Signed-in shell (DESIGN_SYSTEM §7). The chrome is static and prerendered; the household name streams in.
 * Membership is enforced three times: proxy (signed in), requireMember (active member), and RLS in Postgres.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col lg:pl-60">
      <OfflineBanner />
      <header className="on-sky sticky top-0 z-20 bg-[var(--sky)] pt-[env(safe-area-inset-top)] text-ink transition-colors duration-700 print:hidden lg:hidden">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-3 px-4">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <DoorMark size={34} />
            <span className="flex min-w-0 flex-col leading-tight">
              <Wordmark className="text-lg whitespace-nowrap" />
              <Suspense fallback={<span className="text-xs text-accent-text">Unfortunately, still with the same people.</span>}>
                <HouseholdName />
              </Suspense>
            </span>
          </Link>
          <Suspense fallback={<InboxLink count={0} />}>
            <InboxBadge />
          </Suspense>
          <Link
            href="/profile"
            aria-label="Profile and household"
            className="flex size-11 items-center justify-center rounded-full bg-[#0b0d12] active:bg-[#1c212a]"
          >
            <PeopleIcon />
          </Link>
        </div>
      </header>
      <div className="flat">
        <FlatStage />
        <main className="flat-main">
          <div className="stagger flat-column">{children}</div>
        </main>
      </div>
      <Suspense fallback={null}>
        <Dress />
      </Suspense>
      <Suspense fallback={null}>
        <KeepPhone />
      </Suspense>
      <div className="print:hidden">
        <QuickAdd />
        <TabBar />
      </div>
    </div>
  );
}

async function HouseholdName() {
  const me = await requireMember();
  return <span className="truncate text-xs text-accent-text">{me.householdName}</span>;
}

/** Today's festive look, on every screen (D-087). */
async function Dress() {
  const me = await requireMember();
  return <SetLook days={await wardrobe(me.householdId)} />;
}

async function KeepPhone() {
  const me = await requireMember();
  const { publicKey } = pushConfig();
  return publicKey ? <PhoneKeeper userId={me.userId} publicKey={publicKey} /> : null;
}

async function InboxBadge() {
  const me = await requireMember();
  return <InboxLink count={await unreadCount(me.householdId)} />;
}

function InboxLink({ count }: { count: number }) {
  // The label repeats the badge's own text ("9+" past nine) so what's read out matches what's shown.
  const shown = count > 9 ? "9+" : String(count);
  return (
    <Link
      href="/inbox"
      aria-label={count > 0 ? `Inbox, ${shown} unread` : "Inbox"}
      className="relative ml-auto flex size-11 items-center justify-center rounded-full bg-[#0b0d12] active:bg-[#1c212a]"
    >
      <BellIcon />
      {count > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 min-w-5 rounded-full bg-accent px-1 text-center text-xs font-semibold text-accent-ink ring-2 ring-bg"
        >
          {shown}
        </span>
      ) : null}
    </Link>
  );
}
