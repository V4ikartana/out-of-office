"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prepareBillFile } from "@/domain/finance";
import { requireMember } from "@/server/auth";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";

const uuid = z.uuid();

/**
 * Attaches a bill photo (D-043): checks the type from the bytes, strips camera and location data,
 * opens an upload slot, stores the file in the private bucket, then marks it available.
 */
export async function attachBill(form: FormData): Promise<void> {
  await requireMember();
  const expense = uuid.safeParse(form.get("expenseId"));
  if (!expense.success) redirect("/finance/expenses");
  const back = `/finance/expenses/${expense.data}`;
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(`${back}?bill=file`);
  const prepared = prepareBillFile(new Uint8Array(await (file as File).arrayBuffer()));
  if (!prepared.ok) redirect(`${back}?bill=file`);
  const { mime, bytes } = prepared as Extract<typeof prepared, { ok: true }>;
  const supabase = await createSupabaseServerClient();
  const { data: slot, error } = await supabase
    .rpc("begin_expense_attachment", { p_expense: expense.data, p_mime: mime, p_size: bytes.length })
    .single<{ attachment_id: string; storage_path: string }>();
  if (error || !slot) redirect(`${back}?bill=${error && /up to five/.test(error.message) ? "limit" : "failed"}`);
  const up = await supabase.storage.from("receipts").upload(slot.storage_path, bytes, { contentType: mime, upsert: false });
  const { error: done } = await supabase.rpc("finish_expense_attachment", { p_attachment: slot.attachment_id, p_ok: !up.error });
  if (up.error || done) redirect(`${back}?bill=failed`);
  redirect(`${back}?bill=added`);
}

export async function removeBill(form: FormData): Promise<void> {
  await requireMember();
  const expense = uuid.safeParse(form.get("expenseId"));
  const photo = uuid.safeParse(form.get("photoId"));
  if (!expense.success || !photo.success) redirect("/finance/expenses");
  const back = `/finance/expenses/${expense.data}`;
  const supabase = await createSupabaseServerClient();
  const { data: path, error } = await supabase.rpc("remove_expense_attachment", { p_attachment: photo.data });
  if (error || typeof path !== "string") redirect(`${back}?bill=failed`);
  // The row stays on record as removed; the file itself goes. Storage only deletes files the caller may
  // read, and a removed photo is unreadable on purpose, so the delete uses the privileged client, limited
  // to the one path the database just returned after checking this resident's membership.
  // A failed delete leaves an unreadable file only.
  const del = await createSupabaseAdminClient().storage.from("receipts").remove([path as string]);
  if (del.error || !del.data?.length) console.error("bill photo file not deleted", del.error?.message ?? "no file removed");
  redirect(`${back}?bill=removed`);
}
