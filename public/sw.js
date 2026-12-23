/*
 * OOO service worker (FSD-COM-01, D-016).
 * Caches ONLY public, non-personal files: the /offline page, its static build assets and the icons.
 * Signed-in pages, API responses and Supabase traffic are never cached, so a shared or lost phone
 * shows no household data from cache once the session is gone. There is no offline write queue.
 */
const CACHE = "ooo-shell-v1";
const OFFLINE_URL = "/offline";
const ICONS = ["/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const res = await fetch(OFFLINE_URL, { cache: "no-store", credentials: "omit" });
      if (!res.ok) throw new Error(`offline page returned ${res.status}`);
      const html = await res.clone().text();
      await cache.put(OFFLINE_URL, res);
      // The offline page's own CSS/JS are content-hashed public build files.
      const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s)]+/g) ?? [])];
      await cache.addAll([...ICONS, ...assets]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase and anything else: straight to network

  if (req.mode === "navigate") {
    // Network only. On failure show the offline page, never a cached copy of a private page.
    event.respondWith(fetch(req).catch(async () => (await caches.match(OFFLINE_URL)) ?? Response.error()));
    return;
  }

  if (url.pathname.startsWith("/icons/") || url.pathname.startsWith("/_next/static/")) {
    // Public, immutable files: serve from cache when present, otherwise from the network (not stored).
    event.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
  }
});

// ── Push (D-011): only when switched on and a phone has opted in. Payloads carry generic text. ──
const SAFE_PATH = /^\/(?!\/)[A-Za-z0-9/_?=&%.-]*$/; // same rule as safeDeepLink in src/domain/notifications

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title.length <= 60 ? data.title : "OOO";
  const body = typeof data.body === "string" && data.body.length <= 140 ? data.body : "Something changed in OOO.";
  const url = typeof data.url === "string" && SAFE_PATH.test(data.url) ? data.url : "/inbox";
  const tag = typeof data.tag === "string" ? data.tag.slice(0, 100) : undefined;
  event.waitUntil(self.registration.showNotification(title, { body, tag, data: { url }, icon: "/icons/icon-192.png" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data && SAFE_PATH.test(event.notification.data.url) ? event.notification.data.url : "/inbox";
  event.waitUntil(
    (async () => {
      for (const client of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) {
        if (new URL(client.url).origin === self.location.origin && "navigate" in client) {
          await client.focus();
          return client.navigate(url);
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
