/**
 * Confirm tokens (AI_TOOL_REGISTRY §7.1). Binds a confirmation to one user, household, proposal and
 * payload hash, and expires with the proposal. The token itself carries only the expiry.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface TokenClaims {
  userId: string;
  householdId: string;
  proposalId: string;
  payloadHash: string;
  /** Unix seconds. */
  exp: number;
}

export type TokenCheck =
  { ok: true } | { ok: false; reason: "malformed" | "expired" | "invalid" };

function mac(c: TokenClaims, secret: string): Buffer {
  return createHmac("sha256", secret)
    .update(
      [
        c.userId,
        c.householdId,
        c.proposalId,
        c.payloadHash,
        String(c.exp),
      ].join("|"),
    )
    .digest();
}

export function signActionToken(c: TokenClaims, secret: string): string {
  if (secret.length < 32)
    throw new Error("AI_ACTION_SECRET must be at least 32 characters");
  return `${Buffer.from(String(c.exp)).toString("base64url")}.${mac(c, secret).toString("base64url")}`;
}

export function verifyActionToken(
  token: string,
  expected: Omit<TokenClaims, "exp">,
  secret: string,
  now: Date,
): TokenCheck {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1])
    return { ok: false, reason: "malformed" };
  const expText = Buffer.from(parts[0], "base64url").toString();
  if (!/^\d{1,12}$/.test(expText)) return { ok: false, reason: "malformed" };
  const exp = Number(expText);
  if (exp * 1000 <= now.getTime()) return { ok: false, reason: "expired" };
  if (secret.length < 32) return { ok: false, reason: "invalid" };
  const want = mac({ ...expected, exp }, secret);
  const got = Buffer.from(parts[1], "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want))
    return { ok: false, reason: "invalid" };
  return { ok: true };
}
