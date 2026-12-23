import "server-only";
import {
  AiUnavailableError,
  type UnavailableReason,
} from "@/domain/ai";
import {
  MAX_RECEIPT_BYTES,
  RECEIPT_MIME,
  parseReceiptReply,
  receiptPreset,
  receiptRequestBody,
  receiptWarnings,
  stripImageMetadata,
} from "@/domain/ai/receipt";
import { sniffFileType } from "@/domain/vault";
import { istToday } from "@/lib/dates";
import type { Member } from "@/server/auth";
import { recentExpenses } from "@/server/finance/queries";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { aiConfig, type AiConfig } from "./config";
import { internStatus } from "./gateway";

/**
 * Receipt reading (FSD §8.3). The image is checked, stripped of metadata and sent once with no tools.
 * Nothing is stored: not the image, not the reply. The result only prefills the expense form.
 * Logs never include the image or the reply (NFR-02).
 */
export type ReceiptOutcome =
  | {
      ok: true;
      preset: ReturnType<typeof receiptPreset>;
      warnings: ReturnType<typeof receiptWarnings>;
    }
  | { ok: false; code: "off" | "consent" | "type" | "size" | "quota" | "budget" | "unreadable" | "unavailable" | "failed" };

export async function readReceipt(me: Member, bytes: Uint8Array): Promise<ReceiptOutcome> {
  const cfg = aiConfig();
  if (cfg.provider === "disabled") return { ok: false, code: "off" };
  const status = await internStatus(me);
  if (!status.enabled || !status.mine) return { ok: false, code: "consent" }; // nothing is sent
  if (bytes.length === 0 || bytes.length > MAX_RECEIPT_BYTES) return { ok: false, code: "size" };
  const type = sniffFileType(bytes.subarray(0, 16));
  const mime = RECEIPT_MIME.find((m) => m === type?.mime);
  if (!mime) return { ok: false, code: "type" };

  const supabase = await createSupabaseServerClient();
  const quota = await supabase.rpc("use_ai_request", {
    p_household: me.householdId,
    p_max_requests: cfg.userDailyRequests,
    p_max_day_tokens: cfg.userDailyTokens,
    p_max_month_tokens: cfg.householdMonthlyTokens,
  });
  if (quota.error)
    return { ok: false, code: /monthly/.test(quota.error.message) ? "budget" : /daily/.test(quota.error.message) ? "quota" : "failed" };

  const clean = stripImageMetadata(bytes, mime);
  const dataUrl = `data:${mime};base64,${Buffer.from(clean).toString("base64")}`;
  let reply: { text: string; input: number; output: number };
  try {
    reply = await complete(cfg, dataUrl);
  } catch (e) {
    const reason: UnavailableReason = e instanceof AiUnavailableError ? e.reason : "provider_error";
    console.warn(`receipt read failed: ${reason}`);
    return { ok: false, code: "unavailable" };
  }
  if (reply.input + reply.output)
    await supabase.rpc("add_ai_tokens", {
      p_household: me.householdId,
      p_input: Math.min(reply.input, 1_000_000),
      p_output: Math.min(reply.output, 1_000_000),
    });
  const parsed = parseReceiptReply(reply.text);
  if (!parsed.ok) return { ok: false, code: "unreadable" };
  const today = istToday(new Date());
  const recent = (await recentExpenses(me.householdId, 50))
    .filter((e) => e.status === "posted")
    .map((e) => ({ date: e.expenseDate, totalPaise: e.totalPaise }));
  return { ok: true, preset: receiptPreset(parsed.receipt, today), warnings: receiptWarnings(parsed.receipt, today, recent) };
}

async function complete(cfg: AiConfig, dataUrl: string): Promise<{ text: string; input: number; output: number }> {
  if (cfg.provider === "mock") {
    // The offline test provider can't see images: it says so through an empty, low-confidence reading.
    return {
      text: JSON.stringify({ merchant: null, date: null, total_paise: null, currency: null, line_items: [], confidence: 0 }),
      input: 0,
      output: 0,
    };
  }
  const post = async (model: string) => {
    let res: Response;
    try {
      res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify(receiptRequestBody(model, dataUrl, cfg.maxOutputTokens)),
        signal: AbortSignal.timeout(Math.max(cfg.timeoutMs, 30_000)),
        cache: "no-store",
      });
    } catch (e) {
      throw new AiUnavailableError((e as Error).name === "TimeoutError" ? "timeout" : "provider_error");
    }
    if (res.status === 429) throw new AiUnavailableError("rate_limited");
    if (!res.ok) throw new AiUnavailableError("provider_error");
    const body = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string | null } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    } | null;
    const text = body?.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new AiUnavailableError("bad_response");
    return {
      text: text.slice(0, 20_000),
      input: Math.max(0, Math.trunc(body?.usage?.prompt_tokens ?? 0)),
      output: Math.max(0, Math.trunc(body?.usage?.completion_tokens ?? 0)),
    };
  };
  try {
    return await post(cfg.model);
  } catch (e) {
    const retry = e instanceof AiUnavailableError && (e.reason === "rate_limited" || e.reason === "provider_error");
    if (!retry || !cfg.fallbackModel) throw e;
    return post(cfg.fallbackModel);
  }
}
