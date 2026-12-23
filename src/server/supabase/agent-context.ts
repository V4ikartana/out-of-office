import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The verified token of a resident's AI agent, for the length of one MCP request (D-081). While it is set,
 * `createSupabaseServerClient()` acts as that resident with the agent's token instead of the session cookie,
 * so the Intern's existing reads and drafts run under the same RLS.
 */
const store = new AsyncLocalStorage<{ token: string }>();

export function withAgent<T>(ctx: { token: string }, fn: () => Promise<T>): Promise<T> {
  return store.run(ctx, fn);
}

export function agentToken(): string | null {
  return store.getStore()?.token ?? null;
}
