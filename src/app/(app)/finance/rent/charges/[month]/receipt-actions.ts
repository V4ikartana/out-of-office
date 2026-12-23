"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prepareBillFile } from "@/domain/finance";
import { isMonth } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";

const uuid = z.uuid();
const backTo = (form: FormData) => {
  const month = String(form.get("month") ?? "");
  return isMonth(month) ? `/finance/rent/charges/${month}` : "/finance/rent";
};

/** Proof of a rent payment (D-069): same checks as bill photos (type from the bytes, no camera or location data). */
export async function attachRentReceipt(form: FormData): Promise<void> {
  await requireMember();
  const back = backTo(form);
  const payment = uuid.safeParse(form.get("paymentId"));
  if (!payment.success) redirect(back);
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(`${back}?proof=file`);
  const prepared = prepareBillFile(new Uint8Array(await (file as File).arrayBuffer()));
  if (!prepared.ok) redirect(`${back}?proof=file`);
  const { mime, bytes } = prepared as Extract<typeof prepared, { ok: true }>;
  const supabase = await createSupabaseServerClient();
  const { data: slot, error } = await supabase
    .rpc("begin_rent_receipt", { p_payment: payment.data, p_mime: mime, p_size: bytes.length })
    .single<{ attachment_id: string; storage_path: string }>();
  if (error || !slot) redirect(`${back}?proof=${error && /up to three/.test(error.message) ? "limit" : "failed"}`);
  const up = await supabase.storage.from("receipts").upload(slot.storage_path, bytes, { contentType: mime, upsert: false });
  const { error: done } = await supabase.rpc("finish_rent_receipt", { p_attachment: slot.attachment_id, p_ok: !up.error });
  if (up.error || done) redirect(`${back}?proof=failed`);
  redirect(`${back}?proof=added`);
}

export async function removeRentReceipt(form: FormData): Promise<void> {
  await requireMember();
  const back = backTo(form);
  const id = uuid.safeParse(form.get("receiptId"));
  if (!id.success) redirect(back);
  const supabase = await createSupabaseServerClient();
  const { data: path, error } = await supabase.rpc("remove_rent_receipt", { p_attachment: id.data });
  if (error || typeof path !== "string") redirect(`${back}?proof=failed`);
  // As with bill photos: the database checked the payer and returned the one path; a removed file is unreadable
  // on purpose, so the delete uses the privileged client for that path only.
  const del = await createSupabaseAdminClient().storage.from("receipts").remove([path as string]);
  if (del.error || !del.data?.length) console.error("rent proof file not deleted", del.error?.message ?? "no file removed");
  redirect(`${back}?proof=removed`);
}
