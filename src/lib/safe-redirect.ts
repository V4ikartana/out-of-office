/**
 * Only allow same-origin relative paths as post-login destinations (no open redirects).
 * Rejects absolute URLs, protocol-relative "//host", backslash tricks and control characters.
 */
export function safeNextPath(input: string | null | undefined, fallback = "/"): string {
  if (!input) return fallback;
  let value: string;
  try {
    value = decodeURIComponent(input);
  } catch {
    return fallback;
  }
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\\]/.test(value)) return fallback;
  if (value.length > 512) return fallback;
  try {
    const u = new URL(value, "http://ooo.invalid");
    if (u.origin !== "http://ooo.invalid") return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}
