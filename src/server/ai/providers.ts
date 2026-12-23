import "server-only";
import {
  AiUnavailableError,
  mockComplete,
  type ChatMessage,
  type ChatProvider,
  type CompletionRequest,
  type CompletionResponse,
  type ToolCall,
} from "@/domain/ai";
import { istToday } from "@/lib/dates";
import type { AiConfig } from "./config";

/** AI_TOOL_REGISTRY §2.1. Logs never include prompt or reply text (NFR-02). */

const disabled: ChatProvider = {
  id: "disabled",
  async complete() {
    throw new AiUnavailableError("disabled");
  },
};

const mock: ChatProvider = {
  id: "mock",
  async complete(req) {
    return mockComplete({
      messages: req.messages,
      tools: req.tools,
      today: istToday(new Date()),
    });
  },
};

function toWire(m: ChatMessage) {
  if (m.role === "tool")
    return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
  if (m.role === "assistant" && m.toolCalls?.length)
    return {
      role: "assistant",
      content: m.content || null,
      tool_calls: m.toolCalls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: c.argumentsJson },
        ...(c.providerExtra ? { extra_content: c.providerExtra } : {}),
      })),
    };
  return { role: m.role, content: m.content };
}

interface WireResponse {
  choices?: {
    message?: {
      content?: string | null;
      tool_calls?: {
        id?: string;
        function?: { name?: string; arguments?: string };
        extra_content?: unknown;
      }[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

async function post(
  cfg: AiConfig,
  model: string,
  req: CompletionRequest,
): Promise<CompletionResponse> {
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: req.messages.map(toWire),
        ...(req.tools.length
          ? {
              tools: req.tools.map((t) => ({
                type: "function",
                function: {
                  name: t.name,
                  description: t.description,
                  parameters: t.parameters,
                },
              })),
              tool_choice: req.toolChoice,
            }
          : {}),
        max_tokens: req.maxTokens,
      }),
      signal: AbortSignal.timeout(req.timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    throw new AiUnavailableError(
      (e as Error).name === "TimeoutError" ? "timeout" : "provider_error",
    );
  }
  if (res.status === 429) throw new AiUnavailableError("rate_limited");
  if (!res.ok) throw new AiUnavailableError("provider_error");
  let body: WireResponse;
  try {
    body = (await res.json()) as WireResponse;
  } catch {
    throw new AiUnavailableError("bad_response");
  }
  const msg = body.choices?.[0]?.message;
  if (!msg) throw new AiUnavailableError("bad_response");
  const toolCalls: ToolCall[] = (msg.tool_calls ?? [])
    .slice(0, 6)
    .map((c, i) => ({
      id: String(c.id ?? `call_${i}`).slice(0, 80),
      name: String(c.function?.name ?? "").slice(0, 80),
      argumentsJson: String(c.function?.arguments ?? "").slice(0, 20_000),
      // Gemini 3 refuses the next turn (HTTP 400) unless its thought signature comes back (checked 2026-12-16).
      providerExtra:
        c.extra_content && JSON.stringify(c.extra_content).length <= 8_000
          ? c.extra_content
          : undefined,
    }));
  return {
    message: {
      role: "assistant",
      content: String(msg.content ?? ""),
      toolCalls,
    },
    toolCalls,
    usage: {
      inputTokens: Math.max(0, Math.trunc(body.usage?.prompt_tokens ?? 0)),
      outputTokens: Math.max(0, Math.trunc(body.usage?.completion_tokens ?? 0)),
    },
    model,
  };
}

/** OpenAI-compatible Chat Completions (D-019: Gemini's endpoint). One retry on the fallback model when busy. */
function openaiCompatible(cfg: AiConfig): ChatProvider {
  return {
    id: "openai_compatible",
    async complete(req) {
      try {
        return await post(cfg, cfg.model, req);
      } catch (e) {
        const retry =
          e instanceof AiUnavailableError &&
          (e.reason === "rate_limited" || e.reason === "provider_error");
        if (!retry || !cfg.fallbackModel) throw e;
        return post(cfg, cfg.fallbackModel, req);
      }
    },
  };
}

export function providerFor(cfg: AiConfig): ChatProvider {
  if (cfg.provider === "mock") return mock;
  if (cfg.provider === "openai_compatible") return openaiCompatible(cfg);
  return disabled;
}
