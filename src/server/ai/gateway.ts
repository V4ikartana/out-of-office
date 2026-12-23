import "server-only";
import { runTool } from "./tool-runner";
import {
  AI_CONSENT_VERSION,
  AiUnavailableError,
  PROMPT_VERSION,
  TOOL_REGISTRY_VERSION,
  aiCostPaise,
  budgetUse,
  canConfirmTogether,
  cleanReply,
  redactForProvider,
  signActionToken,
  systemPrompt,
  toolDefinitions,
  type ChatMessage,
  type DraftPreview,
  type UnavailableReason,
} from "@/domain/ai";

import { istToday } from "@/lib/dates";

import type { Member } from "@/server/auth";
import {
  activeResidents,
  householdResidents,
} from "@/server/finance/queries";

import { createSupabaseServerClient } from "@/server/supabase/server";
import { aiConfig } from "./config";
import { providerFor } from "./providers";

/**
 * The Intern's request pipeline (AI_TOOL_REGISTRY §7). Every read uses the resident's own session,
 * so RLS limits the Intern to what they can already see. Drafts become action proposals; nothing
 * changes until the resident confirms the card.
 */

// A multi-step request (D-077) needs a look-up round, a drafting round and a reply.
const MAX_LOOPS = 4;
const MAX_CALLS_PER_TURN = 8;
const TURN_BUDGET_MS = 30_000;
const HISTORY = 10;

export interface InternStatus {
  provider: "disabled" | "mock" | "openai_compatible";
  offReason: string | null;
  mine: boolean;
  switchedOn: number;
  residents: number;
  enabled: boolean;
  requestsToday: number;
  dailyRequests: number;
  /** Household totals this IST month (D-071). */
  monthTokens: number;
  monthPercent: number;
  budgetNotice: boolean;
  /** Estimated rupee cost this month, or null when prices aren't configured. */
  monthCostPaise: number | null;
  rateAsOf: string | null;
  /** Circuit breaker: paused until this instant after repeated provider failures. */
  pausedUntil: string | null;
}

export async function internStatus(me: Member): Promise<InternStatus> {
  const cfg = aiConfig();
  const supabase = await createSupabaseServerClient();
  const [summary, usage, month, breaker] = await Promise.all([
    supabase
      .rpc("ai_consent_summary", {
        p_household: me.householdId,
        p_version: AI_CONSENT_VERSION,
      })
      .single<{
        mine: boolean;
        switched_on: number;
        residents: number;
      }>(),
    supabase
      .from("usage_counters")
      .select("requests")
      .eq("household_id", me.householdId)
      .eq("day", istToday(new Date()))
      .maybeSingle(),
    supabase.rpc("ai_month_usage", { p_household: me.householdId }).single<{ input_tokens: number | string; output_tokens: number | string }>(),
    supabase.rpc("ai_breaker_state", { p_household: me.householdId }),
  ]);
  const monthIn = Number(month.data?.input_tokens ?? 0);
  const monthOut = Number(month.data?.output_tokens ?? 0);
  const use = budgetUse(monthIn + monthOut, cfg.householdMonthlyTokens);
  if (summary.error)
    throw new Error(
      `Could not load the Intern's status: ${summary.error.message}`,
    );
  const s = summary.data;
  return {
    provider: cfg.provider,
    offReason: cfg.offReason,
    mine: s.mine,
    switchedOn: s.switched_on,
    residents: s.residents,
    // D-054: each resident switches it on for themselves; nobody waits for the others.
    enabled: cfg.provider !== "disabled",
    requestsToday: (usage.data?.requests as number | undefined) ?? 0,
    dailyRequests: cfg.userDailyRequests,
    monthTokens: monthIn + monthOut,
    monthPercent: use.percent,
    budgetNotice: use.notice,
    monthCostPaise: cfg.prices ? aiCostPaise(monthIn, monthOut, cfg.prices) : null,
    rateAsOf: cfg.rateAsOf,
    pausedUntil: typeof breaker.data === "string" ? breaker.data : null,
  };
}

export interface ThreadMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  proposalIds: string[];
  error: UnavailableReason | "quota" | null;
  createdAt: string;
}

export interface DraftCard {
  id: string;
  tool: string;
  status: "pending" | "executed" | "cancelled" | "expired" | "failed";
  preview: DraftPreview;
  expiresAt: string;
  error: string | null;
  /** Signed confirm token, only while it can still be confirmed. */
  token: string | null;
  /** Touches no money and notifies nobody, so it may be confirmed with others (D-077). */
  quiet: boolean;
}

/** The resident's current chat (owner-only by RLS). Expired chats are deleted first (90-day retention). */
export async function currentThread(me: Member): Promise<{
  id: string | null;
  messages: ThreadMessage[];
  cards: Map<string, DraftCard>;
}> {
  const supabase = await createSupabaseServerClient();
  await supabase
    .from("ai_threads")
    .delete()
    .eq("user_id", me.userId)
    .lt("expires_at", new Date().toISOString());
  const { data: thread } = await supabase
    .from("ai_threads")
    .select("id")
    .eq("household_id", me.householdId)
    .eq("user_id", me.userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!thread) return { id: null, messages: [], cards: new Map() };
  const [msgs, props] = await Promise.all([
    supabase
      .from("ai_messages")
      .select("id, role, content, created_at")
      .eq("thread_id", thread.id)
      .order("created_at")
      .limit(100),
    supabase
      .from("action_proposals")
      .select("id, tool_name, status, preview, expires_at, payload_hash, payload, error")
      .eq("thread_id", thread.id)
      .order("created_at"),
  ]);
  if (msgs.error)
    throw new Error(`Could not load the chat: ${msgs.error.message}`);
  if (props.error)
    throw new Error(`Could not load drafts: ${props.error.message}`);
  const cfg = aiConfig();
  const now = Date.now();
  const cards = new Map<string, DraftCard>();
  for (const p of props.data ?? []) {
    const expiresAt = p.expires_at as string;
    const live = p.status === "pending" && new Date(expiresAt).getTime() > now;
    cards.set(p.id as string, {
      id: p.id as string,
      tool: p.tool_name as string,
      status:
        p.status === "pending" && !live
          ? "expired"
          : (p.status as DraftCard["status"]),
      preview: p.preview as DraftPreview,
      expiresAt,
      error: (p.error as string | null) ?? null,
      quiet: canConfirmTogether(p.tool_name as string, p.payload, p.preview as DraftPreview),
      token:
        live && cfg.actionSecret.length >= 32
          ? signActionToken(
              {
                userId: me.userId,
                householdId: me.householdId,
                proposalId: p.id as string,
                payloadHash: p.payload_hash as string,
                exp: Math.floor(new Date(expiresAt).getTime() / 1000),
              },
              cfg.actionSecret,
            )
          : null,
    });
  }
  const messages = (msgs.data ?? []).map((m) => {
    const c = (m.content ?? {}) as {
      text?: string;
      proposals?: string[];
      error?: ThreadMessage["error"];
    };
    return {
      id: m.id as string,
      role: m.role as "user" | "assistant",
      text: String(c.text ?? ""),
      proposalIds: Array.isArray(c.proposals) ? c.proposals.map(String) : [],
      error: c.error ?? null,
      createdAt: m.created_at as string,
    };
  });
  return { id: thread.id as string, messages, cards };
}

export type TurnOutcome =
  | { ok: true }
  | {
      ok: false;
      code: "off" | "consent" | "quota" | "budget" | "empty" | "failed" | "paused";
    };

export async function runTurn(
  me: Member,
  rawText: string,
): Promise<TurnOutcome> {
  const started = Date.now();
  const text = rawText.trim().slice(0, 1000);
  if (!text) return { ok: false, code: "empty" };
  const cfg = aiConfig();
  const status = await internStatus(me);
  if (cfg.provider === "disabled") return { ok: false, code: "off" };
  if (!status.enabled || !status.mine) return { ok: false, code: "consent" }; // nothing is sent (FSD-AI-01-AC3)
  if (status.pausedUntil) return { ok: false, code: "paused" }; // circuit breaker: no call is made (§12)

  const supabase = await createSupabaseServerClient();
  let { id: threadId, messages: history } = await currentThread(me);
  if (!threadId) {
    const { data, error } = await supabase
      .from("ai_threads")
      .insert({ household_id: me.householdId, user_id: me.userId })
      .select("id")
      .single();
    if (error) return { ok: false, code: "failed" };
    threadId = data.id as string;
    history = [];
  }

  const quota = await supabase.rpc("use_ai_request", {
    p_household: me.householdId,
    p_max_requests: cfg.userDailyRequests,
    p_max_day_tokens: cfg.userDailyTokens,
    p_max_month_tokens: cfg.householdMonthlyTokens,
  });
  if (quota.error)
    return {
      ok: false,
      code: /monthly/.test(quota.error.message)
        ? "budget"
        : /daily/.test(quota.error.message)
          ? "quota"
          : "failed",
    };

  const { text: safeText } = redactForProvider(text);
  const save = (
    role: "user" | "assistant",
    content: object,
    extra: Record<string, unknown> = {},
  ) =>
    supabase.from("ai_messages").insert({
      thread_id: threadId,
      user_id: me.userId,
      role,
      content,
      prompt_version: PROMPT_VERSION,
      ...extra,
    });
  await save("user", { text: safeText });

  const now = new Date();
  const roster = activeResidents(await householdResidents(me.householdId)).map((r) => ({
    userId: r.userId,
    displayName: r.displayName,
  }));
  // The resident's own recent words: money drafts must use amounts and people stated here (D-030).
  const userTexts = [
    ...history.filter((m) => m.role === "user").slice(-3).map((m) => m.text),
    safeText,
  ];
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: systemPrompt({
        today: istToday(now),
        nowIst: new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
        }).format(now),
        name: me.displayName,
        plain: false,
        residents: roster.map((r) => r.displayName),
      }),
    },
    ...history.slice(-HISTORY).map((m) => ({
      role: m.role,
      content: m.proposalIds.length
        ? `${m.text}\n(Prepared ${m.proposalIds.length} draft(s) for confirmation.)`
        : m.text,
    })),
    { role: "user", content: safeText },
  ];

  const provider = providerFor(cfg);
  const tools = toolDefinitions();
  const proposals: string[] = [];
  let usage = { input: 0, output: 0 };
  let model = "";
  let reply = "";
  let calls = 0;
  let rejected = 0;
  try {
    for (let loop = 0; loop < MAX_LOOPS; loop++) {
      if (Date.now() - started > TURN_BUDGET_MS) break;
      const res = await provider.complete({
        messages,
        tools,
        toolChoice: loop === MAX_LOOPS - 1 ? "none" : "auto",
        maxTokens: cfg.maxOutputTokens,
        timeoutMs: cfg.timeoutMs,
      });
      model = res.model;
      usage = {
        input: usage.input + res.usage.inputTokens,
        output: usage.output + res.usage.outputTokens,
      };
      if (!res.toolCalls.length) {
        reply = res.message.content;
        break;
      }
      messages.push({
        role: "assistant",
        content: res.message.content,
        toolCalls: res.toolCalls,
      });
      for (const c of res.toolCalls) {
        calls++;
        const result =
          calls > MAX_CALLS_PER_TURN
            ? {
                error:
                  "Too many steps in one go. Ask the user to take it one thing at a time.",
              }
            : await runTool(me, c.name, c.argumentsJson, (tool, payload, preview) => proposeForIntern(me, threadId, tool, payload, preview, proposals), { roster, userTexts });
        if ("rejected" in result) rejected++;
        messages.push({
          role: "tool",
          toolCallId: c.id,
          content: JSON.stringify(result),
        });
      }
      if (rejected >= 2) {
        reply =
          "I got muddled and stopped there. Nothing was saved. You can do it by hand from the links below.";
        break;
      }
    }
    if (model) await supabase.rpc("ai_breaker_note", { p_household: me.householdId, p_ok: true });
  } catch (e) {
    const reason: UnavailableReason =
      e instanceof AiUnavailableError ? e.reason : "provider_error";
    // Provider trouble counts toward the breaker; an unreadable answer is the model's, not an outage.
    if (reason === "timeout" || reason === "rate_limited" || reason === "provider_error")
      await supabase.rpc("ai_breaker_note", { p_household: me.householdId, p_ok: false });
    await save(
      "assistant",
      { text: "", error: reason, proposals },
      { provider_id: cfg.provider, model: model || null },
    );
    if (usage.input + usage.output)
      await supabase.rpc("add_ai_tokens", {
        p_household: me.householdId,
        p_input: usage.input,
        p_output: usage.output,
      });
    return { ok: true };
  }
  if (!reply)
    reply = proposals.length
      ? "I've prepared it. Check the card and tap Confirm if it's right."
      : "I couldn't finish that. Try asking again, a bit more simply.";
  await save(
    "assistant",
    { text: cleanReply(reply), proposals },
    {
      provider_id: cfg.provider,
      model: model || null,
      tool_registry_version: TOOL_REGISTRY_VERSION,
      input_tokens: usage.input,
      output_tokens: usage.output,
    },
  );
  await supabase.rpc("add_ai_tokens", {
    p_household: me.householdId,
    p_input: Math.min(usage.input, 1_000_000),
    p_output: Math.min(usage.output, 1_000_000),
  });
  return { ok: true };
}

async function proposeForIntern(
  me: Member,
  threadId: string,
  tool: string,
  payload: object,
  preview: DraftPreview,
  proposals: string[],
) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .rpc("create_action_proposal", {
      p_household: me.householdId,
      p_thread: threadId,
      p_tool: tool,
      p_payload: payload,
      p_preview: preview,
      p_version: AI_CONSENT_VERSION,
    })
    .single<{ id: string }>();
  if (error)
    return {
      error: /too many drafts/.test(error.message)
        ? "Too many drafts are waiting. Ask them to confirm or cancel some first."
        : "The draft couldn't be saved.",
    };
  proposals.push(data.id);
  return {
    proposalId: data.id,
    status: "waiting for the user to confirm",
    preview: {
      title: preview.title,
      lines: preview.lines,
      notifies: preview.notifies,
    },
  };
}
