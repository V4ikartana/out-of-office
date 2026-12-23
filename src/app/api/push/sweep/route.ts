import { NextResponse, type NextRequest } from "next/server";
import { purgeArchivedDocuments, type PurgeClient } from "@/server/household/vault-purge";
import { sendDuePushes } from "@/server/push";
import { createSupabaseAdminClient } from "@/server/supabase/admin";

/**
 * The database calls this (pg_net) when a push is planned and every 5 minutes while something is
 * due (D-050). The caller's header must match the secret in the database's Vault (migration 0032);
 * anyone else gets a 404 and learns nothing. The same sweep deletes vault documents archived over 30 days
 * ago (D-074).
 */
export async function POST(request: NextRequest) {
  const given = request.headers.get("x-ooo-sweep") ?? "";
  if (given.length < 32 || given.length > 200) return new NextResponse(null, { status: 404 });
  const { data: allowed } = await createSupabaseAdminClient().rpc("push_sweep_allowed", { p_given: given });
  if (allowed !== true) return new NextResponse(null, { status: 404 });
  const result = await sendDuePushes();
  const vault = await purgeArchivedDocuments(createSupabaseAdminClient() as unknown as PurgeClient).catch(() => ({ purged: 0, failed: -1 }));
  return NextResponse.json({ ...result, vault }, { headers: { "Cache-Control": "no-store" } });
}
