"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prepareIssuePhoto } from "@/domain/repairs";
import { requireMember } from "@/server/auth";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";

const uuid = z.uuid();

/** Adds a photo to a repair issue (D-045): type checked from the bytes, location and camera data stripped. */
export async function addIssuePhoto(form: FormData): Promise<void> {
  await requireMember();
  const issue = uuid.safeParse(form.get("issueId"));
  if (!issue.success) redirect("/household/issues");
  const back = `/household/issues/${issue.data}`;
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(`${back}?photo=file#photos`);
  const prepared = prepareIssuePhoto(new Uint8Array(await (file as File).arrayBuffer()));
  if (!prepared.ok) redirect(`${back}?photo=file#photos`);
  const { mime, bytes } = prepared as Extract<typeof prepared, { ok: true }>;
  const supabase = await createSupabaseServerClient();
  const { data: slot, error } = await supabase
    .rpc("begin_issue_photo", { p_issue: issue.data, p_mime: mime, p_size: bytes.length })
    .single<{ photo_id: string; storage_path: string }>();
  if (error || !slot) redirect(`${back}?photo=${error && /up to three/.test(error.message) ? "limit" : "failed"}#photos`);
  const up = await supabase.storage.from("issue-photos").upload(slot.storage_path, bytes, { contentType: mime, upsert: false });
  const { error: done } = await supabase.rpc("finish_issue_photo", { p_photo: slot.photo_id, p_ok: !up.error });
  if (up.error || done) redirect(`${back}?photo=failed#photos`);
  redirect(`${back}?photo=added#photos`);
}

export async function removeIssuePhoto(form: FormData): Promise<void> {
  await requireMember();
  const issue = uuid.safeParse(form.get("issueId"));
  const photo = uuid.safeParse(form.get("photoId"));
  if (!issue.success || !photo.success) redirect("/household/issues");
  const back = `/household/issues/${issue.data}`;
  const supabase = await createSupabaseServerClient();
  const { data: path, error } = await supabase.rpc("remove_issue_photo", { p_photo: photo.data });
  if (error || typeof path !== "string") redirect(`${back}?photo=failed#photos`);
  // As with bill photos (D-043): storage deletes need read access and a removed photo is unreadable, so the
  // privileged client deletes the one path the database returned after its membership check.
  const del = await createSupabaseAdminClient().storage.from("issue-photos").remove([path as string]);
  if (del.error || !del.data?.length) console.error("issue photo file not deleted", del.error?.message ?? "no file removed");
  redirect(`${back}?photo=removed#photos`);
}
