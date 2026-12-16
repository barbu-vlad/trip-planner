const CACHE = "trip-planner-v4";
const SHELL = ["/", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (event.request.method !== "GET") return;

  // Let cross-origin requests go straight through: third-party APIs (Overpass,
  // Nominatim, OSRM) and map tiles must not be re-fetched by the service
  // worker (which showed up as a duplicate request in devtools) and their
  // giant query URLs are pointless to cache anyway.
  if (url.origin !== self.location.origin) return;

  // Network-first everywhere: always serve the freshest version when online,
  // fall back to the cache when offline. This keeps deploys from getting
  // stuck behind a stale service-worker cache.
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {});
        return res;
      })
      .catch(() =>
        caches.match(event.request, { ignoreSearch: true }).then(
          (cached) => cached || caches.match("/")
        )
      )
  );
});