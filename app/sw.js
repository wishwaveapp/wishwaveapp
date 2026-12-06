/* Offline support. You never need to edit this file. */
const VERSION = "__BUILD_ID__";
const SHELL = "shell-" + VERSION;
const MEDIA = "media-v1";
const SHELL_FILES = [
  "./", "index.html", "style.css", "app.js", "manifest.webmanifest",
  "fonts/chewy.woff2", "fonts/fredoka.woff2",
  "img/bg-hearts.png", "img/bg-hearts-dark.png", "img/glitter-pink.gif", "img/glitter-aqua.gif",
  "img/glitter-gold.gif", "img/glitter-lilac.gif", "img/heart.png", "img/heart-aqua.png", "img/star.png", "img/moon.png",
  "icons/icon-192.png", "icons/icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("shell-") && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function trimMedia(max) {
  const c = await caches.open(MEDIA);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.headers.has("range")) return; // let videos stream normally
  if (/\.(mp4|webm|mov|m4v)$/i.test(url.pathname)) return; // don't fill the phone with videos

  // Page navigations and the content list: network first, offline fallback
  if (req.mode === "navigate" || url.pathname.endsWith("content.json")) {
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(SHELL).then((c) => c.put(req.mode === "navigate" ? "index.html" : req, copy));
        return res;
      }).catch(() => caches.match(req.mode === "navigate" ? "index.html" : req))
    );
    return;
  }

  // Pictures and thumbnails: cache first, keep the latest 300
  if (url.pathname.includes("/thumbs/") || url.pathname.includes("/wishes/")) {
    e.respondWith(
      caches.open(MEDIA).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && res.status === 200) { c.put(req, res.clone()); trimMedia(300); }
        return res;
      })))
    );
    return;
  }

  // App files: cache first, then network
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
