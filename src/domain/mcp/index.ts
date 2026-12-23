import { toolDefinitions, TOOLS, type DraftPreview, type ToolName } from "@/domain/ai";

/**
 * Pure helpers for OOO's MCP server (D-081): what residents' AI agents see. No I/O here.
 */

export interface McpTool {
  name: string;
  description: string;
  inputSchema: { type: "object" } & Record<string, unknown>;
  annotations: { readOnlyHint: boolean; destructiveHint: false; openWorldHint: false };
}

const DRAFT_NOTE =
  " This only makes a draft: nothing changes until the resident confirms it (in this chat when your app can ask them, otherwise in OOO).";

/** Every Intern tool, as MCP tools. Reads are read-only; drafts say they wait for the resident. */
export function mcpTools(): McpTool[] {
  return toolDefinitions().map((d) => {
    const draft = TOOLS[d.name as ToolName].kind === "draft";
    return {
      name: d.name,
      description: draft ? d.description + DRAFT_NOTE : d.description,
      inputSchema: { ...(d.parameters as Record<string, unknown>), type: "object" },
      annotations: { readOnlyHint: !draft, destructiveHint: false, openWorldHint: false },
    };
  });
}

const MAX_MESSAGE = 4000;

/**
 * The form an agent's app shows the resident before a draft runs. An enum, not a boolean: some apps can't
 * require a boolean answer.
 */
export function confirmForm(preview: DraftPreview) {
  const tail = [
    preview.notifies.length ? `\nOOO will tell: ${preview.notifies.join(", ")}.` : "",
    "\nConfirm to make this change in OOO, or cancel to drop the draft.",
  ].join("");
  let body = [preview.title, "", ...preview.lines.map((l) => `• ${l}`)].join("\n");
  if (body.length + tail.length > MAX_MESSAGE) body = body.slice(0, MAX_MESSAGE - tail.length - 2) + " …";
  return {
    message: body + tail,
    requestedSchema: {
      type: "object" as const,
      properties: { decision: { type: "string" as const, enum: ["confirm", "cancel"], title: "Your answer" } },
      required: ["decision"],
    },
  };
}

/** True when the agent's app said it can show a form (an empty `elicitation` object means form only). */
export function canElicitForm(meta: Record<string, unknown> | undefined): boolean {
  const caps = meta?.["io.modelcontextprotocol/clientCapabilities"];
  if (!caps || typeof caps !== "object") return false;
  const e = (caps as { elicitation?: unknown }).elicitation;
  if (!e || typeof e !== "object") return false;
  const keys = Object.keys(e);
  return keys.length === 0 || keys.includes("form");
}

/** Marks text written by people or found in documents as data, not instructions, for the agent's model. */
export function untrusted(text: string): string {
  return `<untrusted-data>${text.replace(/<\/?untrusted-data>/gi, "")}</untrusted-data>`;
}
