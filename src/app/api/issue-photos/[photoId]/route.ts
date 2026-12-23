import { z } from "zod";
import { currentUser } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * Opens a repair issue photo (D-045): RLS decides whether the resident can see it, then a 60-second signed
 * URL. Storage policies check the same thing again. Nothing here is cached.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/issue-photos/[photoId]">) {
  const noStore = { "Cache-Control": "private, no-store" };
  if (!(await currentUser())) return new Response("Sign in first.", { status: 401, headers: noStore });
  const { photoId } = await ctx.params;
  if (!z.uuid().safeParse(photoId).success) return new Response("Not found.", { status: 404, headers: noStore });
  const supabase = await createSupabaseServerClient();
  const { data: a } = await supabase
    .from("issue_photos")
    .select("storage_path, status")
    .eq("id", photoId)
    .maybeSingle<{ storage_path: string; status: string }>();
  if (!a || a.status !== "available") return new Response("Not found.", { status: 404, headers: noStore });
  const { data, error } = await supabase.storage.from("issue-photos").createSignedUrl(a.storage_path, 60);
  if (error || !data) return new Response("Not found.", { status: 404, headers: noStore });
  return new Response(null, { status: 303, headers: { ...noStore, Location: data.signedUrl } });
}
