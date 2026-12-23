import "server-only";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface BillPhoto {
  id: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

/** Bill photos on one expense that finished uploading (D-043). */
export async function billPhotos(expenseId: string): Promise<BillPhoto[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("expense_attachments")
    .select("id, mime, size_bytes, uploaded_by, created_at")
    .eq("expense_id", expenseId)
    .eq("status", "available")
    .order("created_at");
  if (error) throw new Error(`Could not load bill photos: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    mime: r.mime as string,
    sizeBytes: Number(r.size_bytes),
    uploadedBy: r.uploaded_by as string,
    createdAt: r.created_at as string,
  }));
}
