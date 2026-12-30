/* 서비스워커 (오프라인 캐시) — build_web.py가 캐시 이름과 파일 목록을 채워 생성합니다 */
const CACHE = 'elemental-slime-web-v2';
const PREFIX = 'elemental-slime-web-';
const ASSETS = [
  "./",
  "./ads.js",
  "./pwa.js",
  "./game.js",
  "./pwa.css",
  "./style.css",
  "./bh-auth.js",
  "./index.html",
  "./bh-cloud.js",
  "./bh-cloud.css",
  "./og-image.png",
  "./privacy.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-1024.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.indexOf(PREFIX) === 0 && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 광고 등 외부 요청은 그대로 통과

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const fresh = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || fresh;
    })
  );
});
