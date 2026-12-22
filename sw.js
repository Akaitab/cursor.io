// Service worker: caches the complete app shell so the page opens without internet.
// Bump CACHE_VERSION whenever a cached file changes.

const CACHE_VERSION = "game-room-v63";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./config.js",
  "./manifest.webmanifest",
  "./client/app.js",
  "./client/transport.js",
  "./client/room-controller.js",
  "./client/storage.js",
  "./client/avatar.js",
  "./client/ui.js",
  "./client/chat.js",
  "./client/local-host.js",
  "./shared/protocol.js",
  "./shared/room.js",
  "./games/registry.js",
  "./games/bluff/index.js",
  "./games/bluff/rules.js",
  "./games/bluff/ui.js",
  "./games/bluff/sound.js",
  "./games/bluff/bluff.css",
  "./games/bluff/assets/bluff-logo.jpg",
  "./games/bluff/assets/card-king.jpg",
  "./games/bluff/assets/card-queen.jpg",
  "./games/bluff/assets/card-jack.jpg",
  "./games/imposter/index.js",
  "./games/imposter/rules.js",
  "./games/imposter/words.js",
  "./games/imposter/sound.js",
  "./games/imposter/ui.js",
  "./games/imposter/imposter.css",
  "./games/imposter/assets/imposter-logo.jpg",
  "./games/mafia/index.js",
  "./games/mafia/rules.js",
  "./games/mafia/narrator.js",
  "./games/mafia/ui.js",
  "./games/mafia/mafia.css",
  "./games/mafia/assets/mafia-logo.jpg",
  "./games/draw/index.js",
  "./games/draw/rules.js",
  "./games/draw/words.js",
  "./games/draw/ui.js",
  "./games/draw/draw.css",
  "./games/draw/assets/draw-logo.jpg",
  "./games/cambio/index.js",
  "./games/cambio/rules.js",
  "./games/cambio/ui.js",
  "./games/cambio/cambio.css",
  "./games/cambio/assets/cambio-logo.jpg",
  "./games/amongus/index.js",
  "./games/amongus/config.js",
  "./games/amongus/skeld-walls.js",
  "./games/amongus/skeld-map.js",
  "./games/amongus/rules.js",
  "./games/amongus/renderer.js",
  "./games/amongus/tasks-ui.js",
  "./games/amongus/sound.js",
  "./games/amongus/ui.js",
  "./games/amongus/amongus.css",
  "./games/convergence/index.js",
  "./games/convergence/rules.js",
  "./games/convergence/ui.js",
  "./games/convergence/convergence.css",
  "./games/codenames/index.js",
  "./games/codenames/words.js",
  "./games/codenames/rules.js",
  "./games/codenames/ui.js",
  "./games/codenames/codenames.css",
  "./games/amongus/assets/skeld.png",
  "./games/amongus/assets/skeld-blueprint-blue.png",
  "./games/amongus/assets/skeld-blueprint-red.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Server endpoints are never cached.
  if (url.pathname === "/ws" || url.pathname === "/health") return;

  // Page loads: try the network first so a new version can arrive, then fall
  // back to the cached page when there is no internet.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put("./index.html", copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match("./index.html").then((cached) => cached || caches.match("./"))),
    );
    return;
  }

  // Static assets: network first so new deploys arrive immediately, falling back to cache offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request)),
  );
});
