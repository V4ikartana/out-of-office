import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { GuestForm } from "../guest-form";

export const metadata = { title: "Post a guest notice" };

export default function NewGuestPage() {
  return (
    <>
      <PageHeader
        label={{ plain: "Post a guest notice", fun: "Visitor badge" }}
      >
        <p className="text-muted">
          Just the basics: when, and roughly how many.
        </p>
      </PageHeader>
      <Suspense
        fallback={
          <div
            className="h-96 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <NewGuest />
      </Suspense>
    </>
  );
}

async function NewGuest() {
  const me = await requireMember();
  const now = new Date();
  const others = activeResidents(
    await householdResidents(me.householdId),
  ).filter((r) => r.userId !== me.userId);
  return (
    <GuestForm
      defaults={{
        id: "",
        date: istToday(now),
        time: "19:00",
        departureDate: "",
        departureTime: "",
        count: "1",
        type: "",
        description: "",
      }}
      recipients={others.map((r) => r.displayName)}
      nowIso={now.toISOString()}
    />
  );
}
