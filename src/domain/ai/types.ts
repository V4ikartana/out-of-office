/** Provider-neutral chat types (AI_TOOL_REGISTRY §2). OpenAI-compatible Chat Completions shape. */

export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  /** Raw from the model; always re-validated with Zod before use. */
  argumentsJson: string;
  /**
   * Opaque provider data that must be sent back with the call on the next turn (Gemini's
   * thought signature, `extra_content`). Never shown, stored or interpreted.
   */
  providerExtra?: unknown;
}

export interface ChatMessage {
  role: Role;
  content: string;
  toolCallId?: string;
  toolCalls?: ToolCall[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  tools: ToolDefinition[];
  toolChoice: "auto" | "none";
  maxTokens: number;
  timeoutMs: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface CompletionResponse {
  message: ChatMessage;
  toolCalls: ToolCall[];
  usage: Usage;
  model: string;
}

export type ProviderId = "disabled" | "mock" | "openai_compatible";

export interface ChatProvider {
  readonly id: ProviderId;
  complete(req: CompletionRequest): Promise<CompletionResponse>;
}

export type UnavailableReason =
  "disabled" | "timeout" | "rate_limited" | "provider_error" | "bad_response";

/** The provider can't answer. Nothing was saved; the manual forms still work (FSD-AI-06-AC2). */
export class AiUnavailableError extends Error {
  constructor(readonly reason: UnavailableReason) {
    super(`AI unavailable: ${reason}`);
    this.name = "AiUnavailableError";
  }
}
