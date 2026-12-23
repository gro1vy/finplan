const cache = "rovno-v11";
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) =>
        c.addAll([
          "/",
          "/app.js",
          "/core.js",
          "/style.css",
          "/icon.svg",
          "/manifest.webmanifest",
          "/192.png",
          "/512.png",
        ]),
      )
      .then(() => self.skipWaiting()),
  );
self.onactivate = (e) => e.waitUntil(self.clients.claim());
self.onfetch = (e) => {
  if (new URL(e.request.url).pathname === "/api") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
};
