"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildDocument, checkFile } from "@/domain/vault";
import { requireMember } from "@/server/auth";
import { activeResidents, householdResidents } from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";

const id = z.uuid();

/** Checks the file from its bytes, opens an upload slot, stores the file, then ends the quarantine. */
async function store(householdId: string, documentId: string | null, doc: object, file: File, back: string): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = checkFile(bytes.subarray(0, 32), file.size);
  if (!check.ok) redirect(`${back}?error=file`);
  const { mime } = check as Extract<typeof check, { ok: true }>;
  const supabase = await createSupabaseServerClient();
  const { data: slot, error } = await supabase
    .rpc("begin_document_upload", { p_household: householdId, p_document: documentId, p_doc: doc, p_mime: mime, p_size: file.size })
    .single<{ document_id: string; version_id: string; storage_path: string }>();
  if (error || !slot) redirect(`${back}?error=${error && /identity/.test(error.message) ? "identity" : "failed"}`);
  const up = await supabase.storage.from("vault").upload(slot.storage_path, bytes, { contentType: mime, upsert: false });
  const { error: done } = await supabase.rpc("finish_document_upload", { p_version: slot.version_id, p_ok: !up.error });
  if (up.error || done) redirect(`${back}?error=upload`);
  return slot.document_id;
}

export async function uploadDocument(form: FormData): Promise<void> {
  const me = await requireMember();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) redirect("/household/vault/new?error=file");
  const members = activeResidents(await householdResidents(me.householdId)).map((r) => r.userId);
  const built = buildDocument(
    {
      title: String(form.get("title") ?? "").slice(0, 300),
      folder: String(form.get("folder") ?? ""),
      scope: String(form.get("scope") ?? ""),
      memberIds: form.getAll("member").map(String).slice(0, 10),
      tags: String(form.get("tags") ?? "").slice(0, 400),
      identity: form.get("identity") === "1",
      identityConfirmed: form.get("identityConfirmed") === "1",
    },
    { uploaderId: me.userId, members },
  );
  if (!built.ok) redirect(`/household/vault/new?error=${built.field}`);
  const d = (built as Extract<typeof built, { ok: true }>).doc;
  const docId = await store(
    me.householdId,
    null,
    {
      title: d.title,
      folder: d.folder,
      scope: d.scope,
      member_ids: d.memberIds,
      tags: d.tags,
      identity: d.identity,
      identity_confirmed: form.get("identityConfirmed") === "1",
    },
    file as File,
    "/household/vault/new",
  );
  redirect(`/household/vault/${docId}?added=1`);
}

export async function addVersion(form: FormData): Promise<void> {
  const me = await requireMember();
  const doc = id.safeParse(form.get("documentId"));
  if (!doc.success) redirect("/household/vault");
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) redirect(`/household/vault/${doc.data}?error=file`);
  await store(me.householdId, doc.data, {}, file as File, `/household/vault/${doc.data}`);
  redirect(`/household/vault/${doc.data}?version=1`);
}

export async function setArchived(form: FormData): Promise<void> {
  await requireMember();
  const doc = id.safeParse(form.get("documentId"));
  if (!doc.success) redirect("/household/vault");
  const archived = form.get("archived") === "1";
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_document_archived", { p_id: doc.data, p_archived: archived });
  if (error) redirect(`/household/vault/${doc.data}?error=${/too late/.test(error.message) ? "late" : "failed"}`);
  redirect(archived ? "/household/vault?archived=1" : `/household/vault/${doc.data}?restored=1`);
}

const SCOPE = z.enum(["household", "members", "owner_private"]);

/** Change who can see a document (D-074). The database allows only the uploader and checks every rule. */
export async function setScope(form: FormData): Promise<void> {
  const me = await requireMember();
  const doc = id.safeParse(form.get("documentId"));
  if (!doc.success) redirect("/household/vault");
  const back = `/household/vault/${doc.data}`;
  const scope = SCOPE.safeParse(form.get("scope"));
  if (!scope.success) redirect(`${back}?error=scope#who`);
  const residents = activeResidents(await householdResidents(me.householdId)).map((r) => r.userId);
  const members = form.getAll("member").map(String).filter((m) => residents.includes(m));
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_document_scope", {
    p_id: doc.data,
    p_scope: scope.data,
    p_member_ids: scope.data === "members" ? members : null,
    p_identity_confirmed: form.get("identityConfirmed") === "1",
  });
  if (error) {
    const code = /identity/.test(error.message) ? "identity" : /who else/.test(error.message) ? "members" : "failed";
    redirect(`${back}?error=${code}#who`);
  }
  redirect(`${back}?scoped=1`);
}
