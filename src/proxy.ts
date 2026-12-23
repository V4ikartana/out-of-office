import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";

/**
 * Next 16 "proxy" (formerly middleware): refreshes the Supabase session cookie on every
 * navigation and sends signed-out visitors to /login. Household membership is enforced
 * server-side in the (app) layout and by RLS — this is only the first gate.
 */
// /api/push/sweep checks its own secret (D-050); /api/mcp checks the agent's token itself (D-081).
const PUBLIC_PREFIXES = [
  "/login",
  "/auth/",
  "/invite/",
  "/offline",
  "/not-configured",
  "/api/push/sweep",
  "/api/mcp",
  "/.well-known/oauth-protected-resource",
];

export async function proxy(request: NextRequest) {
  const env = publicEnv();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p));

  if (!env) {
    // Honest state instead of pretending: Supabase isn't configured in this environment.
    if (path === "/not-configured") return NextResponse.next();
    return NextResponse.redirect(new URL("/not-configured", request.url));
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });

  // getClaims() verifies the JWT signature (JWKS) — never trust an unverified session cookie.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (path !== "/") url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  response.headers.set("Cache-Control", "private, no-store"); // never cache personalised pages (D-016)
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets, images, icons, the manifest and the service worker.
    "/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)",
  ],
};
