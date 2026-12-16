// Service worker de Herencia · Música.
// Cachea la carcasa de la app para abrir sin conexión; las canciones
// no pasan por aquí, viven en IndexedDB dentro del teléfono.

const CACHE = "herencia-musica-v15";
const CARCASA = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CARCASA)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (evento) => {
  const url = new URL(evento.request.url);
  // Fuentes de Google: cache primero, para que la tipografía Herencia
  // siga ahí sin conexión tras la primera visita.
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    evento.respondWith(
      caches.match(evento.request).then(
        (enCache) =>
          enCache ||
          fetch(evento.request).then((respuesta) => {
            const copia = respuesta.clone();
            caches.open(CACHE).then((cache) => cache.put(evento.request, copia));
            return respuesta;
          })
      )
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  // La app: red primero para recibir actualizaciones, caché de respaldo.
  evento.respondWith(
    fetch(evento.request, { cache: "no-store" })
      .then((respuesta) => {
        const copia = respuesta.clone();
        caches.open(CACHE).then((cache) => cache.put(evento.request, copia));
        return respuesta;
      })
      .catch(() => caches.match(evento.request, { ignoreSearch: true }))
  );
});
