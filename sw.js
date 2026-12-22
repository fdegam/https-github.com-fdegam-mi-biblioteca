// Guarda en el aparato las portadas de la propia web: la segunda vez salen al instante.
// Cada portada tiene un nombre único (si cambia, cambia el nombre), así que nunca queda vieja.
const CAJA = "portadas-1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.includes("/portadas/")) return;
  e.respondWith((async () => {
    const caja = await caches.open(CAJA).catch(() => null);
    const hay = await caja?.match(u.pathname);
    if (hay) return hay;
    const r = await fetch(e.request);
    if (r.status === 200) e.waitUntil(caja?.put(u.pathname, r.clone()).catch(() => {}) ?? Promise.resolve());
    return r;
  })());
});
