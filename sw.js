// Netz zuerst (damit Änderungen an config.json sofort ankommen), sonst der gespeicherte Stand.
const CACHE = "emilias-morgen";
const DATEIEN = ["./", "app.js", "routine.js", "style.css", "config.json", "manifest.webmanifest", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  url.search = "";
  const schluessel = url.href;

  const netz = fetch(schluessel, { cache: "no-cache" }).then(async (antwort) => {
    if (antwort.ok) await (await caches.open(CACHE)).put(schluessel, antwort.clone());
    return antwort;
  });
  e.waitUntil(netz.catch(() => {}));

  e.respondWith((async () => {
    const gespeichert = await (await caches.open(CACHE)).match(schluessel);
    if (!gespeichert) return netz;
    const zuLangsam = new Promise((ok) => setTimeout(ok, 2500, gespeichert));
    return Promise.race([netz.then((a) => (a.ok ? a : gespeichert), () => gespeichert), zuLangsam]);
  })());
});
