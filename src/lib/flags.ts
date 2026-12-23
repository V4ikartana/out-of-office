/**
 * Module flags (D-017: env-driven). A P1 module ships behind its flag; once its tests pass
 * it defaults on, and setting the flag to "false" hides it. The emergency page is never flagged (A-12).
 */
const on = (v: string | undefined) => v !== "false";

export const flags = {
  maintenance: () => on(process.env.NEXT_PUBLIC_FLAG_MAINTENANCE),
  assets: () => on(process.env.NEXT_PUBLIC_FLAG_ASSETS),
  polls: () => on(process.env.NEXT_PUBLIC_FLAG_DECISIONS),
  movies: () => on(process.env.NEXT_PUBLIC_FLAG_MOVIES),
  vault: () => on(process.env.NEXT_PUBLIC_FLAG_VAULT),
  pantry: () => on(process.env.NEXT_PUBLIC_FLAG_PANTRY),
  aiReceipts: () => on(process.env.NEXT_PUBLIC_FLAG_AI_RECEIPTS),
  offboarding: () => on(process.env.NEXT_PUBLIC_FLAG_OFFBOARDING),
};
