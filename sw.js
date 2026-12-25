/* Offline-Speicher der Browser-Fassung. Liste und Kennung schreibt build-web.js. */
const CACHE = 'kartlab-web-b8423b778faf';
const FILES = ["./","aim.js","alfano.js","app.css","app.js","bestof.js","cloud.js","db.js","extras.js","laptimer-csv.js","layouts.js","logo.svg","ltdata.js","ltimport.js","manifest.webmanifest","pooldata.js","raster.js","reglement.js","schema.js","spiel-motor.wav","spiel.js","unipro.js","vendor/firebase/LIESMICH.md","vendor/firebase/SHA256SUMS.txt","vendor/firebase/firebase-app.js","vendor/firebase/firebase-auth.js","vendor/firebase/firebase-firestore.js","vision.js","web-icon-192.png","web-icon-512.png","web.css","web.js"];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' }))))
));
// Kein skipWaiting: eine neue Fassung gilt erst, wenn alle KartLab-Tabs zu sind, nie mitten in einer Session.
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('kartlab-web-') && k !== CACHE).map(k => caches.delete(k))))
));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/__/')) return;
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
