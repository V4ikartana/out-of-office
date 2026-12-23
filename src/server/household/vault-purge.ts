import "server-only";

/**
 * The vault's 30-day purge (D-074). The database lists documents archived over 30 days ago with their
 * files; their files are removed from Storage first, and only then are the rows deleted, so a failed
 * removal leaves the row for the next sweep instead of an orphaned file nobody can find.
 */
export interface PurgeClient {
  rpc(fn: "claim_vault_purge", args: { p_limit: number }): PromiseLike<{ data: { document_id: string; paths: string[] }[] | null; error: unknown }>;
  rpc(fn: "finish_vault_purge", args: { p_document: string }): PromiseLike<{ data: boolean | null; error: unknown }>;
  storage: { from(bucket: "vault"): { remove(paths: string[]): PromiseLike<{ error: unknown }> } };
}

export async function purgeArchivedDocuments(client: PurgeClient, limit = 20): Promise<{ purged: number; failed: number }> {
  const { data, error } = await client.rpc("claim_vault_purge", { p_limit: limit });
  if (error || !data) return { purged: 0, failed: 0 };
  let purged = 0;
  let failed = 0;
  for (const d of data) {
    if (d.paths.length) {
      const removed = await client.storage.from("vault").remove(d.paths);
      if (removed.error) {
        failed++;
        continue;
      }
    }
    const done = await client.rpc("finish_vault_purge", { p_document: d.document_id });
    if (done.error || done.data !== true) failed++;
    else purged++;
  }
  return { purged, failed };
}
