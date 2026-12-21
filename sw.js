// Mode hors ligne : tous les fichiers de la page en cache, servis même sans réseau.
const CACHE = "copycam-marqueurs-proto-5";
// Les fichiers de la lecture automatique (~15 Mo) sont mis en cache à leur première utilisation.
const FICHIERS = ["./", "index.html", "style.css", "tc.js", "ltc.js", "lecture.js", "app.js",
  "synchro.js", "micro.js", "ltc-worklet.js", "manifest.webmanifest", "icone.svg",
  "vendor/tesseract/tesseract.min.js"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((cles) =>
    Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Réseau d'abord (pour recevoir les mises à jour du prototype), cache si hors ligne.
// « no-cache » : toujours redemander au serveur s'il y a du nouveau, jamais une vieille copie
// gardée par le navigateur (GitHub Pages autorise 10 minutes).
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((r) => {
        if (r.ok) {
          const copie = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copie));
        }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
