"use server";
import { redirect } from "next/navigation";
import { isUpiId } from "@/domain/finance/upi";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

export async function saveUpiId(form: FormData): Promise<void> {
  await requireMember();
  const raw = String(form.get("upi") ?? "").trim();
  if (form.get("remove") !== "1" && raw && !isUpiId(raw)) redirect("/profile/upi?error=format");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_my_upi_id", { p_upi: form.get("remove") === "1" ? "" : raw });
  redirect(`/profile/upi?${error ? "error=failed" : "saved=1"}`);
}
