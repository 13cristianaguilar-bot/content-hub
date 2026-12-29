const CACHE = "signal-focus-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./app.css",
  "./app.js",
  "./manifest.webmanifest",
  "./apple-touch-icon.png",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./fonts/Geist-Variable.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetched = fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        return res;
      }).catch(() => cached);
      return cached || fetched;
    }),
  );
});

function apiBase() {
  return "https://udkbnlpnfyjuwlstfxhr.supabase.co/functions/v1";
}

async function postCheckin(occurrenceId, status) {
  const key = await self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(() => null);
  const stored = await readKey();
  if (!stored || !occurrenceId) return;
  await fetch(`${apiBase()}/focus-api`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-focus-key": stored,
      apikey: "sb_publishable_lwmiHRxf1Hdf2Z4b_aJkjg_ck7u1ms4",
    },
    body: JSON.stringify({ action: "checkin", occurrence_id: occurrenceId, status, source: "notification" }),
  });
}

function readKey() {
  return new Promise((resolve) => {
    const req = indexedDB.open("signal-focus", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("kv", "readonly");
      const get = tx.objectStore("kv").get("access_key");
      get.onsuccess = () => resolve(get.result || "");
      get.onerror = () => resolve("");
    };
    req.onerror = () => resolve("");
  });
}

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: "Signal", body: event.data && event.data.text() }; }
  const title = data.title || "Signal";
  const options = {
    body: data.body || "You on it?",
    icon: "./icons/icon-192.png",
    badge: "./icons/icon-96.png",
    tag: data.tag || "signal-focus",
    renotify: true,
    data: { occurrence_id: data.occurrence_id, url: data.url || "./" },
    actions: Array.isArray(data.actions) ? data.actions : [
      { action: "yes", title: "Yes" },
      { action: "soon", title: "Soon" },
      { action: "skip", title: "Skip" },
    ],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  const action = event.action;
  const occurrenceId = event.notification.data && event.notification.data.occurrence_id;
  const target = (event.notification.data && event.notification.data.url) || "./";
  event.notification.close();

  if (action === "yes" || action === "soon" || action === "skip") {
    event.waitUntil(postCheckin(occurrenceId, action));
    return;
  }

  const openUrl = occurrenceId ? `./?checkin=${encodeURIComponent(occurrenceId)}` : target;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.postMessage({ type: "open-checkin", occurrence_id: occurrenceId });
          return client.focus();
        }
      }
      return self.clients.openWindow(openUrl);
    }),
  );
});
