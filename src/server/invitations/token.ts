/**
 * One-time invitation tokens. Only the SHA-256 hash is stored (invitations.token_hash);
 * the raw token lives in the invite link. Must match SQL `public.sha256_hex(text)`.
 * Kept free of Next-specific imports so maintainer scripts can use it too.
 */
import { createHash, randomBytes } from "node:crypto";

export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url"); // 43 chars, 256 bits
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function inviteUrl(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, "")}/invite/${encodeURIComponent(token)}`;
}
