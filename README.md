# Herencia · Música

Reproductor de música **local** en forma de PWA, con la estética «Herencia» de
[usb_monitor](https://github.com/Gothan15/usb_monitor): blanco roto, negro carbón
y dorado latón; Playfair Display, Inter y JetBrains Mono en versalitas.

Las canciones se importan una vez desde Archivos y quedan guardadas en el
teléfono (IndexedDB): suenan sin conexión, sin servidor y sin cuenta.

## Qué trae

- Importar MP3/M4A/AAC/WAV/FLAC/OGG, con título, artista, álbum y carátula
  leídos de las etiquetas ID3 de los MP3.
- Biblioteca con búsqueda y orden, favoritos y listas de reproducción.
- Cola, aleatorio, repetir (todo/una), anterior/siguiente y progreso.
- Reproducción en segundo plano con controles en la pantalla de bloqueo
  (elemento `<audio>` nativo + Media Session).
- Retoma la última canción y posición al reabrir.
- Tema claro/oscuro: sigue al sistema y se puede forzar con el botón Tema.
- Funciona sin conexión tras la primera visita (service worker).

## Desplegar (necesita HTTPS)

Es una web estática sin build. Sirve esta carpeta tal cual en cualquier
alojamiento con HTTPS, por ejemplo:

- **Vercel**: importar el repo o arrastrar la carpeta; sin ajustes.
- **GitHub Pages**: publicar la carpeta en la raíz del repo o en `docs/`.

## Instalar en el iPhone

1. Abre la URL **en Safari** (una sola vez, para instalar).
2. Compartir → **Añadir a pantalla de inicio** → Añadir.
3. Abre «Herencia» desde su icono y toca **Importar** para elegir tus
   canciones en Archivos. Importa después de instalar, para que iOS
   conserve mejor la biblioteca.

## Límites honestos de iOS

- No puede leer la biblioteca de Apple Music ni una carpeta completa:
  los archivos se importan uno a uno (se pueden elegir varios a la vez).
- Si el teléfono se queda sin espacio, iOS puede purgar datos de webs;
  la app pide almacenamiento persistente al importar para reducirlo.
- Las etiquetas se leen de MP3 (ID3); en M4A se usa el nombre del archivo
  («Artista - Título» se separa solo).
