# Honda

Reproductor de música **local** en forma de PWA para iPhone, publicado en
[GitHub Pages](https://gothan15.github.io/herencia-musica/). Las canciones se
importan una vez desde Archivos y quedan guardadas en el teléfono
(IndexedDB): suenan sin conexión, sin servidor y sin cuenta.

Interfaz clara con sombras duras y botones de texto con raya ámbar;
reproductor siempre oscuro, con el botón de play/pausa como un disco que
gira mientras suena la música. Icono «Ecualizador H».

## Qué trae

- Importar MP3/M4A/AAC/WAV/FLAC/OGG (varios a la vez), con título, artista,
  álbum y carátula leídos de las etiquetas ID3 de los MP3. Un parser limpia
  las coletillas de YouTube de los títulos («Official Music Video»,
  «128kbit_AAC», prefijo «Topic -»…), también en canciones ya importadas.
- Biblioteca con búsqueda y orden, favoritos y listas de reproducción.
- Cola, aleatorio, repetir (todo/una), anterior/siguiente y progreso.
- Reproducción en segundo plano con controles en la pantalla de bloqueo
  (elemento `<audio>` nativo + Media Session).
- Carátulas desde YouTube (miniatura del vídeo que coincide), con la clave
  de la API de YouTube guardada solo en el teléfono, nunca en el repo. Si
  una canción no tiene carátula, se genera un cartel con su nombre.
- Letras sincronizadas vía [LRCLIB](https://lrclib.net), sin clave: línea
  actual resaltada, salto al tocar una línea y «Otra versión» para elegir
  a mano. Quedan guardadas en el teléfono.
- Retoma la última canción y posición al reabrir.
- Gesto de atrás deslizando desde el borde izquierdo, animaciones suaves
  y funcionamiento sin conexión tras la primera visita (service worker,
  que además se actualiza solo cuando hay versión nueva).

## Instalar en el iPhone

1. Abre la URL **en Safari** (una sola vez, para instalar).
2. Compartir → **Añadir a pantalla de inicio** → Añadir.
3. Abre «Honda» desde su icono y toca **Importar** para elegir tus
   canciones en Archivos. Importa después de instalar, para que iOS
   conserve mejor la biblioteca. No borres el acceso de la pantalla de
   inicio para reinstalar: iOS puede llevarse la biblioteca local.

## Límites honestos de iOS

- No puede leer la biblioteca de Apple Music ni una carpeta completa:
  los archivos se importan a mano (se pueden elegir varios a la vez).
- Si el teléfono se queda sin espacio, iOS puede purgar datos de webs;
  la app pide almacenamiento persistente al importar para reducirlo.
- Las etiquetas se leen de MP3 (ID3); en M4A se usa el nombre del archivo
  («Artista - Título» se separa solo).
