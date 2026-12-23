/*
 * SE7ENX service worker: makes the web app installable and lets it open offline.
 * API responses and event streams are NEVER cached: device state must always be live.
 */
const CACHE = "se7enx-shell-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("se7enx-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.includes("/api/") || url.pathname.includes("/demo-bridge/")) return;

  // Content-hashed build files never change: cache first. Everything else: network first.
  const immutable = url.pathname.includes("/_next/static/");
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (immutable) {
        const hit = await cache.match(request);
        if (hit) return hit;
      }
      try {
        const response = await fetch(request);
        // Store in the background: the page must not wait for the cache.
        if (response.ok) event.waitUntil(cache.put(request, response.clone()).catch(() => undefined));
        return response;
      } catch (error) {
        const hit = await cache.match(request);
        if (hit) return hit;
        throw error;
      }
    })(),
  );
});
