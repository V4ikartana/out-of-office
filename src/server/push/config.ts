import "server-only";

/**
 * Phone (web push) notifications stay OFF until the household switches them on (D-011, D-050):
 * PUSH_ENABLED=true plus a VAPID key pair. Until then phones can't subscribe and nothing is sent;
 * the database only plans deliveries.
 */
export function pushConfig(): { enabled: boolean; publicKey: string | null } {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
  const enabled =
    process.env.PUSH_ENABLED === "true" &&
    /^[A-Za-z0-9_-]{80,100}$/.test(publicKey) &&
    !!process.env.VAPID_PRIVATE_KEY;
  return { enabled, publicKey: enabled ? publicKey : null };
}

/** Who push services contact about our messages: the app's own address, never a person's email. */
export function vapidSubject(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}
