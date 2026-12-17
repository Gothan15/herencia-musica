// Service worker de Honda.
// Caché primero: la app abre al instante y sin conexión; en segundo
// plano se busca la versión fresca para la próxima apertura. Las
// canciones no pasan por aquí, viven en IndexedDB en el teléfono.

const CACHE = "herencia-musica-v39";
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
  if (url.origin !== self.location.origin &&
      url.hostname !== "fonts.googleapis.com" &&
      url.hostname !== "fonts.gstatic.com") return;
  // Caché primero con refresco en segundo plano: sin conexión abre
  // igual, y con conexión la versión nueva entra en la próxima apertura.
  evento.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const enCache = await cache.match(evento.request, { ignoreSearch: true });
      const red = fetch(evento.request, { cache: "no-store" })
        .then((respuesta) => {
          if (respuesta.ok) cache.put(evento.request, respuesta.clone());
          return respuesta;
        })
        .catch(() => null);
      if (enCache) return enCache;
      const respuesta = await red;
      if (respuesta) return respuesta;
      // Navegación sin red ni copia exacta: la carcasa guardada.
      if (evento.request.mode === "navigate") {
        return cache.match("./index.html", { ignoreSearch: true });
      }
      return Response.error();
    })
  );
});
