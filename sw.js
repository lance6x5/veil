/* Veil · © 2026 Silverlight DevTech. All rights reserved. */
// Offline support. Network first (so updates show up at once), the cache
// when offline. Only this app's own files are ever cached; photos never are.
// All paths are relative, so Veil works from any folder or sub-path.
const VERSION = "0.2.0";
const CACHE = `veil-${VERSION}`;
const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "icon.svg",
  "src/ui/styles.css",
  "src/app/main.js",
  "src/core/bytes.js",
  "src/core/crc32.js",
  "src/core/exif.js",
  "src/core/findings.js",
  "src/core/icc.js",
  "src/core/iptc.js",
  "src/core/jpeg.js",
  "src/core/png.js",
  "src/core/scrub.js",
  "src/core/webp.js",
  "src/core/xmp.js",
  "src/core/zip.js",
  "fonts/special-elite-latin-400-normal.woff2",
  "fonts/nunito-sans-latin-400-normal.woff2",
  "fonts/nunito-sans-latin-600-normal.woff2",
  "fonts/nunito-sans-latin-700-normal.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("veil-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit ?? Response.error())),
  );
});
