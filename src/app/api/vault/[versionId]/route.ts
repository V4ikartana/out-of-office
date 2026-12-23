import { z } from "zod";
import { currentUser } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * Opens a vault file (FSD §6.9): checks the resident can see that version (RLS), then redirects to a
 * 60-second signed URL. Storage policies check the same thing again (AC1). Nothing here is cached.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/vault/[versionId]">) {
  const noStore = { "Cache-Control": "private, no-store" };
  if (!(await currentUser())) return new Response("Sign in first.", { status: 401, headers: noStore });
  const { versionId } = await ctx.params;
  if (!z.uuid().safeParse(versionId).success) return new Response("Not found.", { status: 404, headers: noStore });
  const supabase = await createSupabaseServerClient();
  const { data: v } = await supabase
    .from("document_versions")
    .select("storage_path, status")
    .eq("id", versionId)
    .maybeSingle<{ storage_path: string; status: string }>();
  if (!v || v.status !== "available") return new Response("Not found.", { status: 404, headers: noStore });
  const { data, error } = await supabase.storage.from("vault").createSignedUrl(v.storage_path, 60);
  if (error || !data) return new Response("Not found.", { status: 404, headers: noStore });
  return new Response(null, { status: 303, headers: { ...noStore, Location: data.signedUrl } });
}
