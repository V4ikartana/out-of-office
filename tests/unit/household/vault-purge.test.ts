import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { purgeArchivedDocuments, type PurgeClient } from "@/server/household/vault-purge";

function fake(due: { document_id: string; paths: string[] }[], failPaths: string[] = []) {
  const calls: string[] = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push(`${fn}:${JSON.stringify(args)}`);
      return fn === "claim_vault_purge" ? { data: due, error: null } : { data: true, error: null };
    },
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          calls.push(`remove:${paths.join(",")}`);
          return { error: paths.some((p) => failPaths.includes(p)) ? new Error("storage") : null };
        },
      }),
    },
  } as unknown as PurgeClient;
  return { client, calls };
}

describe("purgeArchivedDocuments (D-074)", () => {
  it("removes files before rows, and keeps the row when a file can't be removed", async () => {
    const { client, calls } = fake([
      { document_id: "d1", paths: ["h/d1/v1", "h/d1/v2"] },
      { document_id: "d2", paths: ["h/d2/v1"] },
      { document_id: "d3", paths: [] },
    ], ["h/d2/v1"]);
    expect(await purgeArchivedDocuments(client)).toEqual({ purged: 2, failed: 1 });
    expect(calls).toEqual([
      'claim_vault_purge:{"p_limit":20}',
      "remove:h/d1/v1,h/d1/v2",
      'finish_vault_purge:{"p_document":"d1"}',
      "remove:h/d2/v1",
      'finish_vault_purge:{"p_document":"d3"}',
    ]);
  });
});
