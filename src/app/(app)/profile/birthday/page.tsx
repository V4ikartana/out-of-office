import { Suspense } from "react";
import { Act } from "@/components/occasions/act";
import { field, primary, quietButton } from "@/components/occasions/parts";
import { PageHeader } from "@/components/shell/page";
import { requireMember } from "@/server/auth";
import { saveMyBirthday } from "@/server/occasion-actions";
import { birthdays } from "@/server/occasions";

export const metadata = { title: "Your birthday" };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function MyBirthdayPage({ searchParams }: PageProps<"/profile/birthday">) {
  return (
    <>
      <PageHeader label={{ plain: "Your birthday" }}>
        <p className="text-muted">Optional. Day and month only: OOO never asks for the year.</p>
      </PageHeader>
      <Suspense fallback={<div className="h-64 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Mine searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Mine({ searchParams }: { searchParams: PageProps<"/profile/birthday">["searchParams"] }) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const mine = (await birthdays(me.householdId)).find((b) => b.userId === me.userId);
  return (
    <>
      {query.saved ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          {query.saved === "removed" ? "Removed. The flat won't mention it." : "Saved. The flat will remember."}
        </p>
      ) : null}
      <Act key={`${mine?.month}-${mine?.day}`} action={saveMyBirthday} className="card flex flex-col gap-3 rounded-3xl p-5">
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-sm">Day</span>
            <select name="day" required defaultValue={mine?.day ?? ""} className={field}>
              <option value="" disabled>
                Day
              </option>
              {Array.from({ length: 31 }, (_, i) => (
                <option key={i + 1}>{i + 1}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm">Month</span>
            <select name="month" required defaultValue={mine?.month ?? ""} className={field}>
              <option value="" disabled>
                Month
              </option>
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-sm">Your flatmates will see this date. They can plan in a space you can&apos;t see.</p>
        {mine ? <p className="text-sm text-muted">Changing or removing the date also clears anything planned for it.</p> : null}
        <button className={`${primary} press`}>Save</button>
      </Act>
      {mine ? (
        <Act action={saveMyBirthday} fields={{ clear: "1" }}>
          <button className={`${quietButton} press`}>Remove my birthday</button>
        </Act>
      ) : null}
    </>
  );
}
