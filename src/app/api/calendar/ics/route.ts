import type { NextRequest } from "next/server";
import { agenda, toIcs } from "@/domain/calendar";
import { addDays, istToday } from "@/lib/dates";
import { currentUser, requireMember } from "@/server/auth";
import { calendarEvents } from "@/server/household/meals";

/**
 * Calendar export (FSD §6.6): the next 90 days of shared household events as an .ics download.
 * Signed in only, `private, no-store`, generated on request; no public feed URL (A-11, FSD-CAL-01-AC3).
 * Meals are left out; they're an optional on-screen layer.
 */
export async function GET(request: NextRequest) {
  if (!(await currentUser())) {
    return new Response("Sign in first.", {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const me = await requireMember();
  const now = new Date();
  const today = istToday(now);
  const range = { from: today, to: addDays(today, 90) };
  const { events } = await calendarEvents(me.householdId, range, {
    meals: false,
  });
  const body = toIcs(agenda(events, range), {
    now,
    host: request.nextUrl.hostname || "ooo.local",
  });
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ooo-household.ics"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
