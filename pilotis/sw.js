/* PILOTIS édition web — service worker. Conçu et développé par Saïd Oufqir. */
const C = 'pilotis-web-v15';   // v3.3 : 🥽 réalité augmentée (ar.js) – fait par Saïd
const FILES = ['./', './index.html', './manifest.json', './ar.js?v=33'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES).catch(()=>{}))); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin === location.origin) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(resp => { const cp = resp.clone(); caches.open(C).then(c => c.put(e.request, cp).catch(()=>{})); return resp; }).catch(()=>caches.match('./index.html'))));
  }
});
