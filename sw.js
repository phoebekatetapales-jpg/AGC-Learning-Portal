/* =====================================================================
   AGC Learning Portal — service worker (makes the portal installable as an app).
   App files: network first, so updates show up straight away; the saved copy is used only offline.
   Supabase requests (logins and data) are never cached.
   Change VERSION to clear old saved copies on everyone's devices.
   ===================================================================== */
const VERSION = "agc-portal-v3";
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
const SHELL = [
  "index.html", "manifest.webmanifest", "favicon.ico",
  "css/base.css", "css/login.css", "css/layout.css", "css/pages.css",
  "js/helpers.js", "js/data.js", "js/config.js", "js/db.js", "js/pwa.js", "js/components.js",
  "js/views/student.js", "js/views/parent.js", "js/views/tutor-hours.js", "js/views/calendar.js",
  "js/views/tutor.js", "js/views/admin.js", "js/views/developer.js", "js/views/profiles.js", "js/views/accounts.js", "js/views/settings.js",
  "js/app.js", "images/logo.jpg", "images/icon-192.png", "images/icon-512.png", "images/apple-touch-icon.png",
  SUPABASE_JS
];

// Save each file on its own, so one failed download can't stop the app from installing.
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(SHELL.map(u =>
    fetch(u, {cache: "no-cache"}).then(res => { if (res.ok) return c.put(u, res); }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  const own = url.origin === self.location.origin, lib = req.url === SUPABASE_JS;
  if (!own && !lib) return;                     // Supabase and anything else: straight to the network
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, {ignoreSearch: true})
      .then(hit => hit || (req.mode === "navigate" ? caches.match("index.html") : undefined))
      .then(hit => hit || Response.error()))
  );
});
