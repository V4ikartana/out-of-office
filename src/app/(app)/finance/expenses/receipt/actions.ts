"use server";
import { requireMember } from "@/server/auth";
import { flags } from "@/lib/flags";
import { readReceipt, type ReceiptOutcome } from "@/server/ai/receipt";

export type ReadState = { status: "idle" } | ({ status: "done"; at: number } & ReceiptOutcome);

export async function readReceiptAction(_prev: ReadState, form: FormData): Promise<ReadState> {
  const me = await requireMember();
  if (!flags.aiReceipts()) return { status: "done", at: Date.now(), ok: false, code: "off" };
  const file = form.get("receipt");
  if (!(file instanceof File) || file.size === 0) return { status: "done", at: Date.now(), ok: false, code: "type" };
  if (file.size > 5 * 1024 * 1024) return { status: "done", at: Date.now(), ok: false, code: "size" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { status: "done", at: Date.now(), ...(await readReceipt(me, bytes)) };
}
