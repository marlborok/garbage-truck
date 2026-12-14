// 離線也能打開：網頁本身先用快取；資料與程式優先抓新的，失敗才用快取
const CACHE = "pupu-v12";
const CORE = ["./", "index.html", "style.css", "app.js", "data/index.json", "data/stores.json", "icons/brands/711.svg", "icons/brands/fami.svg", "icons/brands/ok.svg", "icons/truck-iso.png", "icons/props/bag-black.png", "icons/props/bag-beige.png", "icons/props/bin-recycle.png", "icons/props/bin-food.png", "icons/props/person-bag.png", "icons/props/person-bucket.png", "manifest.webmanifest", "icons/icon.svg",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname.endsWith("tile.openstreetmap.org") || url.hostname.startsWith("nominatim.")) return; // 圖磚與地名搜尋不快取
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request)),
  );
});
