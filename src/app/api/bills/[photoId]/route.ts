import { z } from "zod";
import { currentUser } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

/**
 * Opens a bill photo (D-043) or rent payment proof (D-069): RLS decides whether the resident can see it, then a 60-second signed URL.
 * Storage policies check the same thing again. Nothing here is cached.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/bills/[photoId]">) {
  const noStore = { "Cache-Control": "private, no-store" };
  if (!(await currentUser())) return new Response("Sign in first.", { status: 401, headers: noStore });
  const { photoId } = await ctx.params;
  if (!z.uuid().safeParse(photoId).success) return new Response("Not found.", { status: 404, headers: noStore });
  const supabase = await createSupabaseServerClient();
  const { data: bill } = await supabase
    .from("expense_attachments")
    .select("storage_path, status")
    .eq("id", photoId)
    .maybeSingle<{ storage_path: string; status: string }>();
  const a =
    bill ??
    (
      await supabase
        .from("rent_payment_attachments")
        .select("storage_path, status")
        .eq("id", photoId)
        .maybeSingle<{ storage_path: string; status: string }>()
    ).data;
  if (!a || a.status !== "available") return new Response("Not found.", { status: 404, headers: noStore });
  const { data, error } = await supabase.storage.from("receipts").createSignedUrl(a.storage_path, 60);
  if (error || !data) return new Response("Not found.", { status: 404, headers: noStore });
  return new Response(null, { status: 303, headers: { ...noStore, Location: data.signedUrl } });
}
