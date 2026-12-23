"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildContact } from "@/domain/repairs";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** The two screens that list contacts; anything else falls back to the emergency page. */
const BACK = ["/household/emergency", "/household/vault/contacts"] as const;
const backOf = (form: FormData) => {
  const b = String(form.get("back") ?? "");
  return (BACK as readonly string[]).includes(b) ? b : BACK[0];
};

/** Adds a contact, or edits one when contactId is given (FSD §6.7, §6.9). */
export async function saveContact(form: FormData): Promise<void> {
  const me = await requireMember();
  const back = backOf(form);
  const raw = String(form.get("contactId") ?? "");
  const id = raw ? z.uuid().safeParse(raw) : null;
  if (id && !id.success) redirect(back);
  const anchor = id?.success ? `#c-${id.data}` : "#add";
  const r = buildContact({
    name: String(form.get("name") ?? "").slice(0, 100),
    kind: String(form.get("kind") ?? ""),
    phone: String(form.get("phone") ?? "").slice(0, 30),
    note: String(form.get("note") ?? "").slice(0, 300),
  });
  const at = id?.success ? "&at=edit" : "";
  if (!r.ok) redirect(`${back}?error=${r.field}${at}${anchor}`);
  const c = (r as Extract<typeof r, { ok: true }>).contact;
  const supabase = await createSupabaseServerClient();
  const { data: savedId, error } = await supabase.rpc("save_contact", {
    p_household: me.householdId,
    p_id: id?.success ? id.data : null,
    p_name: c.name,
    p_kind: c.kind,
    p_phone: c.phone,
    p_note: c.note,
  });
  if (error) redirect(`${back}?error=failed${at}${anchor}`);
  redirect(id?.success ? `${back}?saved=edit` : `${back}?saved=1&id=${savedId}#add`);
}

export async function archiveContact(form: FormData): Promise<void> {
  await requireMember();
  const back = backOf(form);
  const c = z.uuid().safeParse(form.get("contactId"));
  if (!c.success) redirect(back);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("archive_contact", { p_id: c.data });
  redirect(error ? `${back}?error=failed` : `${back}?removed=1`);
}
