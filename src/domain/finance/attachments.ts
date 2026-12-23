/**
 * Bill photos attached to an expense (BR-FIN-05, D-043). Pure.
 * Only PDF, JPEG and PNG: for the two image types, camera and location data is stripped before the file is
 * stored, and other image types can't be cleaned that reliably, so they aren't accepted.
 */
import { stripImageMetadata } from "@/domain/ai/receipt";
import { sniffFileType } from "@/domain/vault";

export const MAX_BILL_BYTES = 10 * 1024 * 1024;
export const MAX_BILLS_PER_EXPENSE = 5;
export const BILL_ACCEPT = "application/pdf,image/jpeg,image/png";
export type BillMime = "application/pdf" | "image/jpeg" | "image/png";

export function prepareBillFile(
  bytes: Uint8Array,
): { ok: true; mime: BillMime; bytes: Uint8Array } | { ok: false; message: string } {
  if (bytes.length === 0) return { ok: false, message: "That file is empty." };
  if (bytes.length > MAX_BILL_BYTES) return { ok: false, message: "Bill photos can be up to 10 MB." };
  const t = sniffFileType(bytes.subarray(0, 32));
  if (!t || !["application/pdf", "image/jpeg", "image/png"].includes(t.mime)) {
    return { ok: false, message: "Only a photo (JPEG or PNG) or a PDF." };
  }
  const mime = t.mime as BillMime;
  return { ok: true, mime, bytes: mime === "application/pdf" ? bytes : stripImageMetadata(bytes, mime) };
}
