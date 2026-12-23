import "server-only";
import { cache } from "react";
import type { Folder, Scope } from "@/domain/vault";
import { createSupabaseServerClient } from "@/server/supabase/server";

/** Vault documents the resident may see (RLS: scope), with their finished versions. */

export interface VaultVersion {
  id: string;
  version: number;
  mime: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

export interface VaultDocument {
  id: string;
  title: string;
  folder: Folder;
  scope: Scope;
  memberIds: string[] | null;
  tags: string[];
  containsIdentity: boolean;
  createdBy: string;
  updatedAt: string;
  archivedAt: string | null;
  versions: VaultVersion[];
}

export const vaultDocuments = cache(async (householdId: string): Promise<VaultDocument[]> => {
  const supabase = await createSupabaseServerClient();
  const [docs, versions] = await Promise.all([
    supabase
      .from("documents")
      .select("id, title, folder, scope, member_ids, tags, contains_identity, created_by, updated_at, archived_at")
      .eq("household_id", householdId)
      .order("updated_at", { ascending: false }),
    supabase
      .from("document_versions")
      .select("id, document_id, version, mime, size_bytes, uploaded_by, created_at")
      .eq("household_id", householdId)
      .eq("status", "available")
      .order("version", { ascending: false }),
  ]);
  if (docs.error) throw new Error(`Could not load documents: ${docs.error.message}`);
  if (versions.error) throw new Error(`Could not load document versions: ${versions.error.message}`);
  return (docs.data ?? [])
    .map((d) => ({
      id: d.id as string,
      title: d.title as string,
      folder: d.folder as Folder,
      scope: d.scope as Scope,
      memberIds: (d.member_ids as string[] | null) ?? null,
      tags: (d.tags as string[]) ?? [],
      containsIdentity: Boolean(d.contains_identity),
      createdBy: d.created_by as string,
      updatedAt: d.updated_at as string,
      archivedAt: (d.archived_at as string | null) ?? null,
      versions: (versions.data ?? [])
        .filter((v) => v.document_id === d.id)
        .map((v) => ({
          id: v.id as string,
          version: Number(v.version),
          mime: v.mime as string,
          sizeBytes: Number(v.size_bytes),
          uploadedBy: v.uploaded_by as string,
          createdAt: v.created_at as string,
        })),
    }))
    .filter((d) => d.versions.length > 0); // a document whose first upload never finished isn't shown
});
