import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { classifyPushResponse, digestText } from "@/domain/notifications/push";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { pushConfig, vapidSubject } from "./config";

export interface SweepResult {
  enabled: boolean;
  sent: number;
  retrying: number;
  givenUp: number;
  digests: number;
}

interface Claimed {
  attempt_id: number;
  endpoint: string;
  p256dh: string;
  auth_secret: string;
  title: string;
  body: string;
  deep_link: string;
  tag: string;
  urgent: boolean;
}

const TTL_SECONDS = 12 * 60 * 60;

async function deliver(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url: string; tag: string },
  urgent: boolean,
): Promise<{ status: number | null; error: string | null }> {
  try {
    const res = await sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      {
        TTL: TTL_SECONDS,
        urgency: urgent ? "high" : "normal",
        // No Topic header: Apple rejects it (400 BadWebPushTopic). The payload's tag already makes a
        // newer notification about the same thing replace the older one on the phone.
        timeout: 10_000,
      },
    );
    return { status: res.statusCode, error: null };
  } catch (e) {
    const status = typeof (e as { statusCode?: unknown }).statusCode === "number" ? (e as { statusCode: number }).statusCode : null;
    // Push services explain refusals in the body (Apple: {"reason":"..."}); keep it for diagnosis.
    const body = typeof (e as { body?: unknown }).body === "string" ? (e as { body: string }).body : "";
    const message = e instanceof Error ? e.message : "send failed";
    return { status, error: `${message}${body ? `: ${body}` : ""}`.slice(0, 200) };
  }
}

/**
 * Send every due push (D-050). Called by /api/push/sweep, which the database pings when a push is
 * planned and every 5 minutes when something is due. Safe to run twice at once: claims are leased.
 * Lock-screen text comes only from the database's privacy-safe push_title/push_body.
 */
export async function sendDuePushes(now = new Date()): Promise<SweepResult> {
  const cfg = pushConfig();
  const result: SweepResult = { enabled: cfg.enabled, sent: 0, retrying: 0, givenUp: 0, digests: 0 };
  if (!cfg.enabled || !cfg.publicKey) return result;
  setVapidDetails(vapidSubject(), cfg.publicKey, process.env.VAPID_PRIVATE_KEY ?? "");
  const db = createSupabaseAdminClient();

  for (let round = 0; round < 5; round++) {
    const { data, error } = await db.rpc("claim_push_attempts", { p_limit: 50 });
    if (error || !data?.length) break;
    await Promise.all(
      (data as Claimed[]).map(async (a) => {
        const r = await deliver(
          { endpoint: a.endpoint, p256dh: a.p256dh, auth: a.auth_secret },
          { title: a.title, body: a.body, url: a.deep_link, tag: a.tag },
          a.urgent,
        );
        const outcome = classifyPushResponse(r.status);
        if (outcome === "sent") result.sent++;
        else if (outcome === "retry") result.retrying++;
        else result.givenUp++;
        await db.rpc("finish_push_attempt", {
          p_attempt: a.attempt_id,
          p_outcome: outcome,
          p_status: r.status,
          p_error: r.error,
        });
      }),
    );
    if (data.length < 50) break;
  }

  const { data: digests } = await db.rpc("claim_push_digests", { p_now: now.toISOString() });
  for (const d of (digests ?? []) as { item_count: number; subscriptions: { id: string; endpoint: string; p256dh: string; auth: string }[] }[]) {
    const text = digestText(d.item_count);
    for (const s of d.subscriptions ?? []) {
      const r = await deliver(s, { title: text.title, body: text.body, url: "/inbox", tag: "ooo-digest" }, false);
      const outcome = classifyPushResponse(r.status);
      if (outcome === "gone") await db.rpc("forget_push_subscription", { p_id: s.id });
      if (outcome === "sent") result.digests++;
    }
  }
  return result;
}
