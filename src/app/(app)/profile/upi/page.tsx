import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { Banner, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { saveUpiId } from "./actions";

export const metadata = { title: "Get paid by UPI" };

export default function UpiPage(props: PageProps<"/profile/upi">) {
  return (
    <>
      <PageHeader label={{ plain: "Get paid by UPI", fun: "Accounts receivable" }}>
        <p className="text-muted">
          Add your UPI ID and housemates who owe you get a &quot;Pay with UPI&quot; button with the amount filled in.
        </p>
      </PageHeader>
      <Suspense fallback={<div className="h-40 shimmer rounded-3xl bg-surface-sunken" aria-label="Loading" />}>
        <Form searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/profile/upi">["searchParams"] }) {
  const [me, sp] = await Promise.all([requireMember(), searchParams]);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("profiles").select("upi_id").eq("id", me.userId).maybeSingle();
  const current = (data?.upi_id as string | null) ?? "";
  return (
    <>
      {sp.saved ? <Banner>Saved.</Banner> : null}
      {sp.error === "format" ? <Banner tone="warn">That doesn&apos;t look like a UPI ID. It looks like name@bank, for example demo@okaxis.</Banner> : null}
      {sp.error === "failed" ? <Banner tone="warn">That didn&apos;t save. Please try again.</Banner> : null}
      <form action={saveUpiId} className="card flex flex-col gap-3 rounded-3xl p-5">
        <label className="flex flex-col gap-1 text-sm">
          Your UPI ID
          <input name="upi" defaultValue={current} inputMode="email" autoComplete="off" autoCapitalize="none" placeholder="name@bank" maxLength={120} className={inputClass} />
        </label>
        <button className={primaryButton}>Save</button>
        {current ? (
          <button name="remove" value="1" className={secondaryButton}>
            Remove my UPI ID
          </button>
        ) : null}
      </form>
      <p className="text-xs text-muted">
        Your housemates can see it, like your name. The app never moves money: their UPI app does, and the payment still
        needs recording here and your confirmation.
      </p>
    </>
  );
}
