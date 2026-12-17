// Honda — reproductor local para iPhone (PWA).
// Las canciones viven en IndexedDB dentro del teléfono: sin servidor,
// sin cuenta y sin conexión una vez importadas. El audio va siempre
// por el elemento <audio> nativo, que es lo que iOS deja seguir
// sonando con la pantalla bloqueada.

"use strict";

// ─── Iconos SVG (sin emojis, en el tono de la casa) ───
const ICONOS = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pausa: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  siguiente: '<svg class="trazo" viewBox="0 0 24 24"><path d="M18 5v14M5 5l9 7-9 7z"/></svg>',
  anterior: '<svg class="trazo" viewBox="0 0 24 24"><path d="M6 5v14M19 5L10 12l9 7z"/></svg>',
  aleatorio: '<svg class="trazo cruce" viewBox="0 0 24 24"><path d="M3 8c6-2 12-2 18 0"><animate attributeName="d" dur="4.8s" repeatCount="indefinite" keyTimes="0;.22;.38;.62;.78;1" values="M3 8c6-2 12-2 18 0;M3 8c6-2 12-2 18 0;M3 6c6 0 12 12 18 12;M3 16c6 2 12 2 18 0;M3 18c6 0 12-12 18-12;M3 8c6-2 12-2 18 0"/></path><path d="M3 16c6 2 12 2 18 0"><animate attributeName="d" dur="4.8s" repeatCount="indefinite" keyTimes="0;.22;.38;.62;.78;1" values="M3 16c6 2 12 2 18 0;M3 16c6 2 12 2 18 0;M3 18c6 0 12-12 18-12;M3 8c6-2 12-2 18 0;M3 6c6 0 12 12 18 12;M3 16c6 2 12 2 18 0"/></path></svg>',
  aleatorioNo: '<svg class="trazo" viewBox="0 0 24 24"><path d="M3 8c6-2 12-2 18 0"/><path d="M3 16c6 2 12 2 18 0"/></svg>',
  repetir: '<svg class="trazo giro" viewBox="0 0 24 24"><path d="M5 9a7 7 0 0 1 12-3l2 2M19 15a7 7 0 0 1-12 3l-2-2"/></svg>',
  repetirUna: '<svg class="trazo" viewBox="0 0 24 24"><path d="M5 9a7 7 0 0 1 12-3l2 2M19 15a7 7 0 0 1-12 3l-2-2"/><text x="12" y="15.5" text-anchor="middle" font-size="9" font-weight="800" fill="currentColor" stroke="none">1</text></svg>',
  corazon: '<svg viewBox="0 0 24 24"><path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.31C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z"/></svg>',
  corazonLleno: '<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
  puntos: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
};

// Carátula por defecto: el propio icono de la PWA.
const CARATULA_DEFECTO = "icons/icon-512.png";

// ─── Estado ───
const estado = {
  canciones: [],        // metadatos sin el blob (el blob se pide al reproducir)
  listas: [],           // {id, nombre, ids:[...]}
  vista: "biblioteca",  // biblioteca | favoritos | listas
  listaAbierta: null,   // id de la lista que se está viendo
  cola: [],             // ids en el orden de reproducción actual
  indice: -1,           // posición dentro de la cola
  actualId: null,
  aleatorio: false,
  escuchadas: new Set(), // ids ya sonados en esta corrida aleatoria
  preparado: null,      // {indice, url} de la siguiente, precargada
  repetir: "no",        // no | todo | una
  urlActual: null,      // objectURL del audio en curso
  urlsCaratulas: new Map(),
  archivos: new Map(),  // id -> Blob de audio, listo para sonar al instante
  tipos: new Map(),     // id -> tipo MIME detectado por la cabecera del archivo
  desbloqueado: false,  // el <audio> ya sonó una vez dentro de un gesto
  letra: { abierta: false, id: null, lineas: [], indice: -1, scrollManualHasta: 0, cargada: false },
};

const $ = (id) => document.getElementById(id);
const audio = $("audio");

// ─── IndexedDB: metadatos, archivos y listas por separado ───
function abrirBD() {
  return new Promise((resolver, rechazar) => {
    const peticion = indexedDB.open("herencia-musica", 4);
    peticion.onupgradeneeded = (evento) => {
      const bd = peticion.result;
      if (evento.oldVersion < 1) {
        bd.createObjectStore("canciones", { keyPath: "id" });
        bd.createObjectStore("listas", { keyPath: "id" });
      }
      if (evento.oldVersion < 2) {
        bd.createObjectStore("archivos", { keyPath: "id" });
      }
      if (evento.oldVersion < 3) {
        bd.createObjectStore("caratulas", { keyPath: "id" });
      }
      if (evento.oldVersion < 4) {
        bd.createObjectStore("letras", { keyPath: "id" });
      }
      if (evento.oldVersion === 1) {
        // Migración v1: archivo y carátula salen del registro de la
        // canción a sus almacenes, sin perder la biblioteca.
        const archivos = peticion.transaction.objectStore("archivos");
        const caratulas = peticion.transaction.objectStore("caratulas");
        const canciones = peticion.transaction.objectStore("canciones");
        canciones.openCursor().onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          const cancion = cursor.value;
          if (cancion.archivo) {
            archivos.put({ id: cancion.id, archivo: cancion.archivo });
          }
          if (cancion.caratula) {
            caratulas.put({ id: cancion.id, caratula: cancion.caratula });
          }
          if (cancion.archivo || cancion.caratula) {
            delete cancion.archivo;
            delete cancion.caratula;
            cursor.update(cancion);
          }
          cursor.continue();
        };
      }
      if (evento.oldVersion === 2) {
        // Migración v2 -> v3: la carátula sale del almacén de archivos
        // para poder cambiarla sin re-guardar nunca el Blob de audio.
        const caratulas = peticion.transaction.objectStore("caratulas");
        const archivos = peticion.transaction.objectStore("archivos");
        archivos.openCursor().onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          const registro = cursor.value;
          if (registro.caratula) {
            caratulas.put({ id: registro.id, caratula: registro.caratula });
            delete registro.caratula;
            cursor.update(registro);
          }
          cursor.continue();
        };
      }
    };
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => rechazar(peticion.error);
  });
}
async function enBD(almacen, modo, operacion) {
  const bd = await abrirBD();
  return new Promise((resolver, rechazar) => {
    const tx = bd.transaction(almacen, modo);
    const peticion = operacion(tx.objectStore(almacen));
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => rechazar(peticion.error);
    tx.oncomplete = () => bd.close();
  });
}
const bdTodas = (almacen) => enBD(almacen, "readonly", (s) => s.getAll());
const bdUna = (almacen, id) => enBD(almacen, "readonly", (s) => s.get(id));
const bdGuardar = (almacen, valor) => enBD(almacen, "readwrite", (s) => s.put(valor));
const bdBorrar = (almacen, id) => enBD(almacen, "readwrite", (s) => s.delete(id));

// ─── Utilidades ───
const nuevoId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const escapar = (texto) =>
  String(texto ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
function formatearTiempo(segundos) {
  if (!isFinite(segundos) || segundos < 0) return "0:00";
  const m = Math.floor(segundos / 60);
  const s = Math.floor(segundos % 60);
  return m + ":" + String(s).padStart(2, "0");
}
let temporizadorToast = null;
function toast(mensaje) {
  const el = $("toast");
  el.textContent = mensaje;
  el.hidden = false;
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => (el.hidden = true), 3400);
}
// Sin carátula: cartel generado con el nombre de la canción, estilo Tinta.
const caratulasGeneradas = new Map();
function caratulaGenerada(cancion) {
  const clave = `${cancion.id}|${cancion.titulo}|${cancion.artista}`;
  if (caratulasGeneradas.has(clave)) return caratulasGeneradas.get(clave);
  const lienzo = document.createElement("canvas");
  lienzo.width = lienzo.height = 600;
  const ctx = lienzo.getContext("2d");
  const fondo = ctx.createLinearGradient(0, 0, 600, 600);
  fondo.addColorStop(0, "#2C251B"); fondo.addColorStop(1, "#171410");
  ctx.fillStyle = fondo; ctx.fillRect(0, 0, 600, 600);
  ctx.fillStyle = "#F2A007"; ctx.fillRect(0, 0, 600, 18);
  ctx.fillStyle = "#F2A007";
  ctx.font = '700 30px "Space Mono", monospace';
  ctx.fillText((cancion.artista || "Honda").toUpperCase().slice(0, 26), 48, 96);
  const palabras = (cancion.titulo || "Sin título").toUpperCase().split(/\s+/);
  let tamano = 92, lineas = [];
  while (tamano > 40) {
    ctx.font = `900 ${tamano}px "Schibsted Grotesk", system-ui, sans-serif`;
    lineas = []; let linea = "";
    for (const palabra of palabras) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (ctx.measureText(prueba).width > 504 && linea) { lineas.push(linea); linea = palabra; }
      else linea = prueba;
    }
    if (linea) lineas.push(linea);
    if (lineas.length <= 4) break;
    tamano -= 12;
  }
  ctx.fillStyle = "#F5EFE1";
  lineas.slice(0, 4).forEach((linea, i) => ctx.fillText(linea, 48, 210 + i * (tamano * 1.08)));
  ctx.fillStyle = "#F2A007"; ctx.fillRect(48, 516, 120, 8);
  ctx.font = '700 26px "Space Mono", monospace';
  ctx.fillStyle = "#CFC3A5";
  ctx.fillText("HONDA", 48, 562);
  const url = lienzo.toDataURL("image/png");
  caratulasGeneradas.set(clave, url);
  return url;
}
function urlCaratula(cancion) {
  if (!cancion.caratula) return caratulaGenerada(cancion);
  if (!estado.urlsCaratulas.has(cancion.id)) {
    estado.urlsCaratulas.set(cancion.id, URL.createObjectURL(cancion.caratula));
  }
  return estado.urlsCaratulas.get(cancion.id);
}

// ─── Metadatos ID3 de los MP3 (título, artista, álbum y carátula) ───
function decodificarTextoID3(bytes) {
  if (!bytes.length) return "";
  const codificacion = bytes[0];
  const datos = bytes.subarray(1);
  try {
    if (codificacion === 3) return new TextDecoder("utf-8").decode(datos).replace(/\0.*$/, "").trim();
    if (codificacion === 1) return new TextDecoder("utf-16").decode(datos).replace(/\0.*$/, "").trim();
    if (codificacion === 2) return new TextDecoder("utf-16be").decode(datos).replace(/\0.*$/, "").trim();
    return new TextDecoder("iso-8859-1").decode(datos).replace(/\0.*$/, "").trim();
  } catch {
    return "";
  }
}
async function leerID3(archivo) {
  const resultado = {};
  try {
    const cabecera = new Uint8Array(await archivo.slice(0, 10).arrayBuffer());
    if (cabecera[0] !== 0x49 || cabecera[1] !== 0x44 || cabecera[2] !== 0x33) return resultado; // no es "ID3"
    const version = cabecera[3];
    const tamano =
      ((cabecera[6] & 0x7f) << 21) | ((cabecera[7] & 0x7f) << 14) |
      ((cabecera[8] & 0x7f) << 7) | (cabecera[9] & 0x7f);
    const datos = new Uint8Array(await archivo.slice(10, 10 + tamano).arrayBuffer());
    let pos = 0;
    while (pos + 10 <= datos.length) {
      const id = String.fromCharCode(...datos.subarray(pos, pos + 4));
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      let largo;
      if (version === 4) {
        largo = ((datos[pos + 4] & 0x7f) << 21) | ((datos[pos + 5] & 0x7f) << 14) |
                ((datos[pos + 6] & 0x7f) << 7) | (datos[pos + 7] & 0x7f);
      } else {
        largo = (datos[pos + 4] << 24) | (datos[pos + 5] << 16) |
                (datos[pos + 6] << 8) | datos[pos + 7];
      }
      if (largo <= 0 || pos + 10 + largo > datos.length) break;
      const cuerpo = datos.subarray(pos + 10, pos + 10 + largo);
      if (id === "TIT2") resultado.titulo = decodificarTextoID3(cuerpo);
      else if (id === "TPE1") resultado.artista = decodificarTextoID3(cuerpo);
      else if (id === "TALB") resultado.album = decodificarTextoID3(cuerpo);
      else if (id === "APIC") {
        // APIC: codificación, tipo MIME terminado en 0, tipo de imagen,
        // descripción terminada en 0 (o doble 0 en UTF-16) y la imagen.
        let i = 1;
        while (i < cuerpo.length && cuerpo[i] !== 0) i++;
        const mime = new TextDecoder("iso-8859-1").decode(cuerpo.subarray(1, i)) || "image/jpeg";
        i += 2; // el 0 del MIME y el byte de tipo de imagen
        if (cuerpo[0] === 1 || cuerpo[0] === 2) {
          while (i + 1 < cuerpo.length && !(cuerpo[i] === 0 && cuerpo[i + 1] === 0)) i += 2;
          i += 2;
        } else {
          while (i < cuerpo.length && cuerpo[i] !== 0) i++;
          i += 1;
        }
        if (i < cuerpo.length) {
          resultado.caratula = new Blob([cuerpo.subarray(i)], { type: mime });
        }
      }
      pos += 10 + largo;
    }
  } catch {
    // Sin metadatos no pasa nada: se usa el nombre del archivo.
  }
  return resultado;
}

// Duración real del archivo, leyéndola con un <audio> temporal.
function leerDuracion(archivo) {
  return new Promise((resolver) => {
    const url = URL.createObjectURL(archivo);
    const temporal = new Audio();
    const terminar = (valor) => { URL.revokeObjectURL(url); resolver(valor); };
    temporal.preload = "metadata";
    temporal.onloadedmetadata = () => terminar(isFinite(temporal.duration) ? temporal.duration : 0);
    temporal.onerror = () => terminar(0);
    setTimeout(() => terminar(0), 6000);
    temporal.src = url;
  });
}

// ─── Importar canciones desde Archivos ───
// ─── Parser de títulos: fuera coletillas de descarga ───
function limpiarTitulo(titulo) {
  let t = String(titulo || "").replace(/_+/g, " ");
  // Segmentos entre paréntesis/corchetes que son coletilla, no parte del tema:
  // (Official Music Video), (128kbit_AAC), [HD], (Lyrics), (Remastered 2011)…
  t = t.replace(/[([][^)\]]*(official|oficial|music\s*video|lyric|audio|video|visualizer|remaster|kbit|kbps|aac|mp3|flac|opus|ogg|m4a|wav|hd|4k|8k)[^)\]]*[)\]]/gi, " ");
  // Coletillas sueltas encadenadas al final: «OFFICIAL VIDEO 128kbit 2»,
  // «(128kbit_AAC) (2)», «Official Audio 320kbps»… se quitan en bucle.
  let antes;
  do {
    antes = t;
    t = t.replace(/\s*[-|]?\s*(official\s+)?(lyric\s+video|music\s+video|video\s+oficial|audio\s+oficial|official\s+audio|official\s+video|lyrics?|audio|video|visualizer|hd|4k|8k)\s*$/i, "");
    t = t.replace(/[\s_-]*\d+\s*(kbit|kbps)(\s*(aac|mp3|flac|opus|ogg|m4a|wav))?\s*$/i, "");
    t = t.replace(/\s*\(\d+\)\s*$/, "");
    t = t.replace(/\s+\d+\s*$/, (m) => (/kbit|kbps|video|audio/i.test(antes) ? "" : m));
  } while (t !== antes);
  // «feat guardin» sin punto ni paréntesis queda como «(feat. guardin)».
  t = t.replace(/\s+feat\.?\s+([^()]+)$/i, " (feat. $1)");
  t = t.replace(/^topic\s*-\s*/i, "");
  // Guiones bajos de nombre de archivo y espacios de sobra.
  t = t.replace(/_+/g, " ").replace(/\s+/g, " ").replace(/\s*[-|]\s*$/, "").trim();
  return t || String(titulo || "").trim();
}
function limpiarArtista(artista) {
  return String(artista || "").replace(/\s*-\s*topic$/i, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
}
async function importar(archivos) {
  const audios = [...archivos].filter(
    (a) => a.type.startsWith("audio/") || /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(a.name)
  );
  if (!audios.length) {
    toast("No se reconoció ningún archivo de audio.");
    return;
  }
  // Pedir almacenamiento persistente para que iOS no purgue la biblioteca.
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(() => {});
  }
  let importadas = 0;
  for (const archivo of audios) {
    toast("Importando " + (importadas + 1) + " de " + audios.length + "…");
    const meta = await leerID3(archivo);
    const sinExtension = archivo.name.replace(/\.[^.]+$/, "");
    // Respaldo con el nombre: «Artista - Título»
    const partes = sinExtension.split(/\s+-\s+/);
    const cancion = {
      id: nuevoId(),
      titulo: limpiarTitulo(meta.titulo || (partes.length > 1 ? partes.slice(1).join(" - ") : sinExtension)),
      artista: limpiarArtista(meta.artista || (partes.length > 1 ? partes[0] : "Artista desconocido")),
      album: meta.album || "",
      caratula: meta.caratula || null,
      duracion: await leerDuracion(archivo),
      tamano: archivo.size,
      favorito: false,
      anadida: Date.now() + importadas,
    };
    const caratula = cancion.caratula;
    delete cancion.caratula;
    await bdGuardar("canciones", cancion);
    // El Blob completo va aparte: esto es lo que suena sin conexión.
    await bdGuardar("archivos", { id: cancion.id, archivo });
    if (caratula) await bdGuardar("caratulas", { id: cancion.id, caratula });
    importadas++;
  }
  await cargar();
  toast(importadas === 1 ? "1 canción importada." : importadas + " canciones importadas.");
}

// ─── Qué se ve según vista, búsqueda y orden ───
function cancionesVisibles() {
  const texto = $("busqueda").value.trim().toLowerCase();
  let lista = estado.canciones.slice();
  if (estado.vista === "favoritos") lista = lista.filter((c) => c.favorito);
  if (estado.vista === "listas" && estado.listaAbierta) {
    const listaObj = estado.listas.find((l) => l.id === estado.listaAbierta);
    const ids = listaObj ? listaObj.ids : [];
    lista = ids.map((id) => lista.find((c) => c.id === id)).filter(Boolean);
  }
  if (texto) {
    lista = lista.filter((c) =>
      (c.titulo + " " + c.artista + " " + c.album).toLowerCase().includes(texto)
    );
  }
  const orden = $("orden").value;
  if (orden === "titulo") lista.sort((a, b) => a.titulo.localeCompare(b.titulo, "es"));
  else if (orden === "artista") lista.sort((a, b) => a.artista.localeCompare(b.artista, "es") || a.titulo.localeCompare(b.titulo, "es"));
  else if (!(estado.vista === "listas" && estado.listaAbierta)) {
    lista.sort((a, b) => b.anadida - a.anadida);
  }
  return lista;
}

function pintar() {
  const cont = $("contenido");
  // La animación de entrada solo al cambiar de vista: repintar por un
  // favorito o una edición no debe flashear la página entera.
  const claveVista = estado.vista + "|" + (estado.listaAbierta || "");
  if (estado.claveVistaPintada !== claveVista) {
    estado.claveVistaPintada = claveVista;
    cont.classList.remove("sin-animacion", "entra");
    void cont.offsetWidth;
    cont.classList.add("entra");
  } else {
    cont.classList.remove("entra");
    cont.classList.add("sin-animacion");
  }
  document.querySelectorAll(".vista").forEach((b) =>
    b.classList.toggle("activa", b.dataset.vista === estado.vista)
  );
  const contenido = $("contenido");
  const hayCanciones = estado.canciones.length > 0;
  $("vacio").hidden = hayCanciones;
  contenido.innerHTML = "";

  if (estado.vista === "listas" && !estado.listaAbierta) {
    ($("resumen") || {}).textContent = "03 · Listas — " + (estado.listas.length
      ? estado.listas.length + (estado.listas.length === 1 ? " lista" : " listas")
      : "aún no hay listas");
    const botonNueva = document.createElement("button");
    botonNueva.className = "btn-nueva-lista";
    botonNueva.textContent = "+ Nueva lista";
    botonNueva.onclick = crearLista;
    contenido.appendChild(botonNueva);
    for (const lista of estado.listas) {
      const tarjeta = document.createElement("div");
      tarjeta.className = "tarjeta-lista";
      tarjeta.innerHTML =
        '<div class="fila-textos"><h3>' + escapar(lista.nombre) + "</h3>" +
        '<span class="versalitas">' + lista.ids.length +
        (lista.ids.length === 1 ? " canción" : " canciones") + "</span></div>";
      const abrir = document.createElement("button");
      abrir.className = "pill pill-borde";
      abrir.textContent = "Abrir";
      abrir.onclick = () => { estado.listaAbierta = lista.id; pintar(); };
      const sonar = document.createElement("button");
      sonar.className = "boton-redondo";
      sonar.innerHTML = '<span class="h-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
      sonar.setAttribute("aria-label", "Reproducir la lista " + lista.nombre);
      sonar.onclick = () => {
        const ids = lista.ids.filter((id) => estado.canciones.some((c) => c.id === id));
        if (ids.length) reproducirCola(ids, 0);
        else toast("La lista está vacía.");
      };
      const borrar = document.createElement("button");
      borrar.className = "icono-btn";
      borrar.innerHTML = ICONOS.puntos;
      borrar.setAttribute("aria-label", "Acciones de la lista");
      borrar.onclick = () => abrirHojaLista(lista);
      tarjeta.append(abrir, sonar, borrar);
      contenido.appendChild(tarjeta);
    }
    return;
  }

  const visibles = cancionesVisibles();
  let resumen = visibles.length + (visibles.length === 1 ? " canción" : " canciones");
  if (estado.vista === "listas" && estado.listaAbierta) {
    const listaObj = estado.listas.find((l) => l.id === estado.listaAbierta);
    resumen = (listaObj ? listaObj.nombre : "Lista") + " · " + resumen;
    const volver = document.createElement("button");
    volver.className = "pill pill-borde";
    volver.textContent = "← Todas las listas";
    volver.onclick = () => { estado.listaAbierta = null; pintar(); };
    contenido.appendChild(volver);
  }
  const seccion = estado.vista === "favoritos" ? "02 · Favoritos — "
    : estado.vista === "listas" ? "03 · " : "01 · Biblioteca — ";
  ($("resumen") || {}).textContent = hayCanciones ? seccion + resumen : "";

  if (hayCanciones && !visibles.length) {
    const p = document.createElement("p");
    p.className = "versalitas";
    p.style.padding = "28px 4px";
    p.textContent = estado.vista === "favoritos"
      ? "Marca el corazón en una canción para verla aquí."
      : "Nada coincide con la búsqueda.";
    contenido.appendChild(p);
  }

  visibles.forEach((cancion, indiceFila) => {
    const fila = document.createElement("div");
    fila.className = "fila" + (cancion.id === estado.actualId ? " sonando" : "");

    const principal = document.createElement("button");
    principal.className = "fila-principal";
    principal.innerHTML =
      '<img class="caratula mini" alt="" src="' + urlCaratula(cancion) + '">' +
      '<span class="fila-textos"><span class="fila-titulo">' + escapar(cancion.titulo) + "</span>" +
      '<span class="fila-artista">' + escapar(cancion.artista) +
      (cancion.album ? " · " + escapar(cancion.album) : "") + "</span></span>" +
      '<span class="fila-duracion">' + formatearTiempo(cancion.duracion) + "</span>";
    principal.onclick = () => {
      const ids = visibles.map((c) => c.id);
      reproducirCola(ids, ids.indexOf(cancion.id));
    };

    const corazon = document.createElement("button");
    corazon.className = "icono-btn" + (cancion.favorito ? " favorito" : "");
    corazon.innerHTML = cancion.favorito ? ICONOS.corazonLleno : ICONOS.corazon;
    corazon.setAttribute("aria-label", "Favorito");
    corazon.onclick = () => alternarFavorito(cancion.id);

    const menu = document.createElement("button");
    menu.className = "icono-btn";
    menu.innerHTML = ICONOS.puntos;
    menu.setAttribute("aria-label", "Acciones de " + cancion.titulo);
    menu.onclick = () => abrirHojaCancion(cancion);

    fila.style.setProperty("--i", Math.min(indiceFila, 12));
    fila.append(principal, corazon, menu);
    contenido.appendChild(fila);
  });
}

async function alternarFavorito(id) {
  const meta = await bdUna("canciones", id);
  if (!meta) return;
  meta.favorito = !meta.favorito;
  // Solo metadatos: el archivo no se toca ni se re-guarda.
  delete meta.archivo;
  delete meta.caratula;
  await bdGuardar("canciones", meta);
  const enMemoria = estado.canciones.find((c) => c.id === id);
  if (enMemoria) enMemoria.favorito = meta.favorito;
  pintar();
}

// ─── Listas de reproducción ───
async function crearLista(nombrePrevio) {
  const nombre = prompt("Nombre de la lista", nombrePrevio || "");
  if (!nombre || !nombre.trim()) return null;
  const lista = { id: nuevoId(), nombre: nombre.trim(), ids: [] };
  await bdGuardar("listas", lista);
  estado.listas.push(lista);
  pintar();
  return lista;
}
async function anadirALista(lista, cancion) {
  if (lista.ids.includes(cancion.id)) {
    toast("Ya está en «" + lista.nombre + "».");
    return;
  }
  lista.ids.push(cancion.id);
  await bdGuardar("listas", lista);
  toast("Añadida a «" + lista.nombre + "».");
  pintar();
}

// ─── Hoja de acciones ───
function cerrarHoja() {
  $("hoja").hidden = true;
  $("velo").hidden = true;
}
function abrirHoja(titulo, acciones) {
  $("hoja-titulo").textContent = titulo;
  const caja = $("hoja-acciones");
  caja.innerHTML = "";
  for (const accion of acciones) {
    const boton = document.createElement("button");
    boton.className = "hoja-accion" + (accion.peligro ? " peligro" : "");
    boton.textContent = accion.texto;
    boton.onclick = async () => { cerrarHoja(); await accion.hacer(); };
    caja.appendChild(boton);
  }
  $("velo").hidden = false;
  $("hoja").hidden = false;
}
function abrirHojaCancion(cancion) {
  const acciones = [
    {
      texto: "Reproducir ahora",
      hacer: () => reproducirCola([cancion.id], 0),
    },
    {
      texto: cancion.favorito ? "Quitar de favoritos" : "Añadir a favoritos",
      hacer: () => alternarFavorito(cancion.id),
    },
    {
      texto: "Editar nombre…",
      hacer: async () => {
        const titulo = prompt("Título de la canción:", cancion.titulo);
        if (titulo === null) return;
        const artista = prompt("Artista:", cancion.artista || "");
        if (artista === null) return;
        cancion.titulo = titulo.trim() || cancion.titulo;
        cancion.artista = artista.trim() || "Artista desconocido";
        cancion.editado = true;
        // Solo metadatos: la carátula vive en su almacén, no se re-guarda.
        const { caratula, archivo, ...metadatos } = cancion;
        await bdGuardar("canciones", metadatos);
        estado.urlsCaratulas.delete(cancion.id);
        pintar();
        if (estado.actualId === cancion.id) pintarReproductor(cancion);
        toast("Nombre guardado.");
      },
    },
    {
      texto: "Buscar carátula en YouTube",
      hacer: () => abrirHojaCaratula(cancion),
    },
    ...(cancion.caratula || cancion.respaldo ? [{
      texto: "Quitar carátula y nombre de YouTube",
      hacer: async () => {
        await bdBorrar("caratulas", cancion.id);
        delete cancion.caratula;
        if (cancion.respaldo) {
          cancion.titulo = cancion.respaldo.titulo;
          cancion.artista = cancion.respaldo.artista;
          delete cancion.respaldo;
        }
        const { caratula, ...metadatos } = cancion;
        await bdGuardar("canciones", metadatos);
        estado.urlsCaratulas.delete(cancion.id);
        caratulasGeneradas.delete(cancion.id);
        pintar();
        if (estado.actualId === cancion.id) pintarReproductor(cancion);
        toast("Carátula quitada y nombre restaurado.");
      },
    }] : []),
    {
      texto: "Letra sincronizada",
      hacer: async () => {
        if (estado.actualId !== cancion.id) await reproducirCola([cancion.id], 0);
        $("reproductor").hidden = false;
        if (!estado.letra.abierta) alternarLetra();
      },
    },
  ];
  for (const lista of estado.listas) {
    acciones.push({
      texto: "Añadir a «" + lista.nombre + "»",
      hacer: () => anadirALista(lista, cancion),
    });
  }
  acciones.push({
    texto: "Nueva lista con esta canción…",
    hacer: async () => {
      const lista = await crearLista();
      if (lista) await anadirALista(lista, cancion);
    },
  });
  if (estado.vista === "listas" && estado.listaAbierta) {
    acciones.push({
      texto: "Quitar de esta lista",
      hacer: async () => {
        const lista = estado.listas.find((l) => l.id === estado.listaAbierta);
        if (!lista) return;
        lista.ids = lista.ids.filter((id) => id !== cancion.id);
        await bdGuardar("listas", lista);
        pintar();
      },
    });
  }
  acciones.push({
    texto: "Eliminar de la biblioteca",
    peligro: true,
    hacer: async () => {
      if (!confirm("¿Eliminar «" + cancion.titulo + "» de la biblioteca?")) return;
      await bdBorrar("canciones", cancion.id);
      await bdBorrar("archivos", cancion.id);
      await bdBorrar("caratulas", cancion.id);
      await bdBorrar("letras", cancion.id);
      estado.urlsCaratulas.delete(cancion.id);
      estado.archivos.delete(cancion.id);
      estado.tipos.delete(cancion.id);
      for (const lista of estado.listas) {
        if (lista.ids.includes(cancion.id)) {
          lista.ids = lista.ids.filter((id) => id !== cancion.id);
          await bdGuardar("listas", lista);
        }
      }
      estado.canciones = estado.canciones.filter((c) => c.id !== cancion.id);
      estado.cola = estado.cola.filter((id) => id !== cancion.id);
      if (estado.actualId === cancion.id) detener();
      pintar();
      pintarAlmacenamiento();
      toast("Canción eliminada.");
    },
  });
  abrirHoja(cancion.titulo, acciones);
}
function abrirHojaLista(lista) {
  abrirHoja(lista.nombre, [
    {
      texto: "Renombrar",
      hacer: async () => {
        const nombre = prompt("Nuevo nombre", lista.nombre);
        if (!nombre || !nombre.trim()) return;
        lista.nombre = nombre.trim();
        await bdGuardar("listas", lista);
        pintar();
      },
    },
    {
      texto: "Eliminar la lista (las canciones se quedan)",
      peligro: true,
      hacer: async () => {
        if (!confirm("¿Eliminar la lista «" + lista.nombre + "»?")) return;
        await bdBorrar("listas", lista.id);
        estado.listas = estado.listas.filter((l) => l.id !== lista.id);
        if (estado.listaAbierta === lista.id) estado.listaAbierta = null;
        pintar();
      },
    },
  ]);
}

// ─── Reproducción ───
async function reproducirCola(ids, indice) {
  estado.cola = ids.slice();
  estado.escuchadas = new Set();
  estado.preparado = null;
  await reproducirEn(indice);
}
// Aleatorio sin repetir: se elige entre las que aún no sonaron en esta
// corrida; cuando ya sonaron todas, la bolsa se reinicia sin repetir
// la que está sonando.
function destinoAleatorio() {
  let candidatas = estado.cola
    .map((id, i) => i)
    .filter((i) => i !== estado.indice && !estado.escuchadas.has(estado.cola[i]));
  if (!candidatas.length) {
    estado.escuchadas = new Set([estado.actualId]);
    candidatas = estado.cola.map((id, i) => i).filter((i) => i !== estado.indice);
  }
  return candidatas[Math.floor(Math.random() * candidatas.length)];
}
// La siguiente se decide y se precarga mientras suena la actual: con la
// pantalla apagada iOS da poco margen al terminar una canción, y así el
// cambio es inmediato sin esperar a IndexedDB ni a crear la URL.
const precarga = new Audio();
precarga.preload = "auto";
function prepararSiguiente() {
  estado.preparado = null;
  if (estado.cola.length < 2 || estado.repetir === "una") return;
  const indice = estado.aleatorio
    ? destinoAleatorio()
    : (estado.indice + 1) % estado.cola.length;
  const id = estado.cola[indice];
  const archivo = estado.archivos.get(id);
  if (!archivo) return;
  const url = urlAudio(id, archivo);
  estado.preparado = { indice, url };
  precarga.src = url;
  precarga.load();
}
function urlAudio(id, archivo) {
  const tipo = estado.tipos.get(id) || archivo.type || "audio/mpeg";
  const blob = archivo.type === tipo ? archivo : new Blob([archivo], { type: tipo });
  return URL.createObjectURL(blob);
}
async function detectarTipo(archivo) {
  try {
    const b = new Uint8Array(await archivo.slice(0, 16).arrayBuffer());
    const texto = String.fromCharCode(...b.slice(0, 12));
    if (texto.slice(4, 8) === "ftyp") return "audio/mp4";
    if (texto.startsWith("OggS")) return "audio/ogg";
    if (texto.startsWith("fLaC")) return "audio/flac";
    if (texto.startsWith("RIFF")) return "audio/wav";
    if (texto.startsWith("ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  } catch { /* se usa el tipo guardado */ }
  return archivo.type || "audio/mpeg";
}
function sonar(id, archivo) {
  if (!archivo || !archivo.size) {
    toast("Ese archivo quedó vacío en la biblioteca: elimínalo y vuelve a importarlo.");
    return;
  }
  if (estado.urlActual) URL.revokeObjectURL(estado.urlActual);
  estado.urlActual = estado.preparado && estado.cola[estado.preparado.indice] === id
    ? estado.preparado.url
    : urlAudio(id, archivo);
  estado.preparado = null;
  audio.src = estado.urlActual;
  // Sesión de audio de reproducción: suena aunque el interruptor de
  // silencio esté puesto y iOS la trata como música de verdad.
  if (navigator.audioSession) {
    try { navigator.audioSession.type = "playback"; } catch { /* sin soporte */ }
  }
  // play() se llama en el acto, dentro del gesto del toque: si antes
  // se espera a IndexedDB, iOS lo rechaza y la canción no arranca.
  audio.play().then(() => { estado.desbloqueado = true; }).catch((error) =>
    toast("No arrancó (" + error.name + "): toca el botón de reproducir de abajo.")
  );
  pintarReproductor(cancionActual());
  if (!document.hidden) pintar();
  guardarSesion();
  prepararSiguiente();
}
async function reproducirEn(indice) {
  if (indice < 0 || indice >= estado.cola.length) return;
  const id = estado.cola[indice];
  estado.indice = indice;
  estado.actualId = id;
  estado.escuchadas.add(id);
  const enMemoria = estado.archivos.get(id);
  if (enMemoria) {
    sonar(id, enMemoria);
    return;
  }
  // Respaldo por si el archivo no estaba cargado en memoria.
  const registro = await bdUna("archivos", id);
  if (!registro || !registro.archivo) {
    toast("Esa canción ya no está en la biblioteca.");
    return;
  }
  estado.archivos.set(id, registro.archivo);
  sonar(id, registro.archivo);
}
function cancionActual() {
  return estado.canciones.find((c) => c.id === estado.actualId) || null;
}
function detener() {
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  estado.actualId = null;
  estado.indice = -1;
  $("barra").hidden = true;
  $("reproductor").hidden = true;
}
function siguiente(manual) {
  if (!estado.cola.length) return;
  if (estado.repetir === "una" && !manual) {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }
  let destino;
  if (estado.aleatorio && estado.cola.length > 1) {
    destino = estado.preparado ? estado.preparado.indice : destinoAleatorio();
  } else {
    destino = estado.indice + 1;
    if (destino >= estado.cola.length) {
      if (estado.repetir === "todo" || manual) destino = 0;
      else { audio.pause(); return; }
    }
  }
  reproducirEn(destino);
}
function anterior() {
  // Como los reproductores de verdad: si ya sonó un trecho, reinicia.
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  const destino = estado.indice - 1;
  reproducirEn(destino < 0 ? estado.cola.length - 1 : destino);
}
function alternarPlay() {
  if (!estado.actualId) {
    const visibles = cancionesVisibles();
    if (visibles.length) reproducirCola(visibles.map((c) => c.id), 0);
    return;
  }
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

function pintarReproductor(cancion) {
  const c = cancion || cancionActual();
  if (!c) return;
  $("barra").hidden = false;
  $("barra-titulo").textContent = c.titulo;
  $("barra-artista").textContent = c.artista;
  $("barra-caratula").src = urlCaratula(c);
  $("rep-titulo").textContent = c.titulo;
  $("rep-artista").textContent = c.artista;
  $("rep-album").textContent = c.album || "Honda";
  const caratulaRep = $("rep-caratula");
  if (caratulaRep.src !== urlCaratula(c)) {
    caratulaRep.src = urlCaratula(c);
    caratulaRep.classList.remove("cambio");
    void caratulaRep.offsetWidth; // reinicia la animación de cambio
    caratulaRep.classList.add("cambio");
  }
  $("rep-total").textContent = formatearTiempo(c.duracion || audio.duration);
  if (estado.letra.abierta && estado.letra.id !== c.id) cargarLetra(c);
  pintarBotonesPlay();
  pintarModo();
  // Pantalla de bloqueo: título, artista, carátula y controles.
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
      title: c.titulo,
      artist: c.artista,
      album: c.album || "Honda",
        artwork: [{ src: urlCaratula(c), sizes: "512x512" }],
      });
    } catch { /* carátula no aceptada: el resto sigue */ }
  }
}
function pintarBotonesPlay() {
  document.body.classList.toggle("sonando", !audio.paused);
  // Sin triángulo ni pausa dibujados: las barras forman la acción.
  // En pausa dibujan el triángulo de play; sonando bailan como ecualizador.
  const barras = '<span class="h-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
  $("barra-play").innerHTML = barras;
  $("btn-play").innerHTML = barras;
  if ("mediaSession" in navigator) {
    navigator.mediaSession.playbackState = audio.paused ? "paused" : "playing";
  }
}
function pintarModo() {
  // Solo se redibuja el icono cuando su modo cambia de verdad: reescribir
  // el SVG reiniciaría la animación (el cruce vivo volvería a empezar y
  // repetir saltaría al ángulo inicial) al tocar el otro botón o al
  // repintar el reproductor.
  const btnAleatorio = $("btn-aleatorio");
  btnAleatorio.classList.toggle("activo", estado.aleatorio);
  const claveAleatorio = estado.aleatorio ? "si" : "no";
  if (btnAleatorio.dataset.modo !== claveAleatorio) {
    btnAleatorio.dataset.modo = claveAleatorio;
    btnAleatorio.innerHTML = estado.aleatorio ? ICONOS.aleatorio : ICONOS.aleatorioNo;
  }
  const btnRepetir = $("btn-repetir");
  btnRepetir.classList.toggle("activo", estado.repetir !== "no");
  if (btnRepetir.dataset.modo !== estado.repetir) {
    btnRepetir.dataset.modo = estado.repetir;
    btnRepetir.innerHTML = estado.repetir === "una" ? ICONOS.repetirUna : ICONOS.repetir;
  }
  const partes = [];
  if (estado.aleatorio) partes.push("Aleatorio");
  if (estado.repetir === "todo") partes.push("Repetir todo");
  if (estado.repetir === "una") partes.push("Repetir esta");
  $("rep-modo").textContent = partes.join(" · ");
}

// Guardar la sesión para retomar donde ibas al reabrir la app.
function guardarSesion() {
  try {
    localStorage.setItem("herencia-sesion", JSON.stringify({
      cola: estado.cola,
      indice: estado.indice,
      posicion: audio.currentTime || 0,
      aleatorio: estado.aleatorio,
      repetir: estado.repetir,
      // Las ya sonadas en la corrida aleatoria: si iOS mata la app con
      // la pantalla apagada, al reabrir la bolsa sigue donde iba y no
      // vuelve a soltar las mismas canciones.
      escuchadas: [...estado.escuchadas],
    }));
  } catch { /* almacenamiento lleno: no es grave */ }
}
async function restaurarSesion() {
  try {
    const sesion = JSON.parse(localStorage.getItem("herencia-sesion") || "null");
    if (!sesion || !sesion.cola || !sesion.cola.length) return;
    const idGuardado = sesion.cola[sesion.indice || 0];
    estado.cola = sesion.cola.filter((id) => estado.canciones.some((c) => c.id === id));
    estado.aleatorio = !!sesion.aleatorio;
    estado.repetir = sesion.repetir || "no";
    if (!estado.cola.length) return;
    // Si alguna canción de la cola ya no existe, el índice guardado
    // apuntaría a otra: se busca la que sonaba por su id.
    const indiceGuardado = estado.cola.indexOf(idGuardado);
    estado.indice = indiceGuardado >= 0
      ? indiceGuardado
      : Math.min(Math.max(sesion.indice || 0, 0), estado.cola.length - 1);
    estado.actualId = estado.cola[estado.indice];
    // La bolsa aleatoria se retoma tal cual quedó, con la actual
    // contada como sonada aunque la sesión sea de antes de guardarla.
    estado.escuchadas = new Set(
      (sesion.escuchadas || []).filter((id) => estado.cola.includes(id))
    );
    estado.escuchadas.add(estado.actualId);
    const archivo = estado.archivos.get(estado.actualId);
    if (!archivo) return;
    estado.urlActual = urlAudio(estado.actualId, archivo);
    audio.src = estado.urlActual;
    audio.addEventListener("loadedmetadata", function alCargar() {
      audio.removeEventListener("loadedmetadata", alCargar);
      if (sesion.posicion && sesion.posicion < audio.duration - 2) {
        audio.currentTime = sesion.posicion;
      }
    });
    pintarReproductor(cancionActual());
    // La siguiente queda decidida y precargada desde ya, igual que
    // cuando la canción arranca normal: si le das play y apagas la
    // pantalla, el primer cambio también va sin esperar.
    prepararSiguiente();
  } catch { /* sesión corrupta: se empieza de cero */ }
}

// ─── Carga inicial ───
async function cargar() {
  const [canciones, listas, archivos, caratulasBD] = await Promise.all([
    bdTodas("canciones"), bdTodas("listas"), bdTodas("archivos"), bdTodas("caratulas"),
  ]);
  // Referencias a los Blob en memoria (no cargan el audio entero):
  // permiten que play() ocurra dentro del gesto del toque.
  estado.archivos = new Map(
    archivos.filter((a) => a.archivo).map((a) => [a.id, a.archivo])
  );
  const caratulas = new Map(caratulasBD.map((a) => [a.id, a.caratula]));
  estado.canciones = canciones.map((c) => ({
    ...c,
    titulo: c.editado ? c.titulo : limpiarTitulo(c.titulo),
    artista: c.editado ? c.artista : limpiarArtista(c.artista),
    ...(function () {
      const art = limpiarArtista(c.artista);
      const tit = limpiarTitulo(c.titulo);
      if ((!art || /^artista desconocido$/i.test(art)) && tit.includes(" - ")) {
        const partes = tit.split(" - ");
        return { artista: partes[0].trim(), titulo: partes.slice(1).join(" - ").trim() };
      }
      return {};
    })(),
    caratula: caratulas.get(c.id) || c.caratula || null,
  }));
  for (const c of estado.canciones) {
    const original = canciones.find((o) => o.id === c.id);
    if (original && (original.titulo !== c.titulo || original.artista !== c.artista)) {
      const { caratula, ...meta } = c;
      bdGuardar("canciones", meta).catch(() => {});
    }
  }
  estado.listas = listas;
  estado.tipos = new Map(await Promise.all(
    [...estado.archivos].map(async ([id, archivo]) => [id, await detectarTipo(archivo)])
  ));
  pintar();
  pintarAlmacenamiento();
}
async function pintarAlmacenamiento() {
  const el = $("almacenamiento"); if (!el) return;
  const totalMB = estado.canciones.reduce((suma, c) => suma + (c.tamano || 0), 0) / 1048576;
  let texto = estado.canciones.length + " canciones · " + totalMB.toFixed(1) + " MB en el teléfono";
  if (navigator.storage && navigator.storage.estimate) {
    try {
      const { usage, quota } = await navigator.storage.estimate();
      if (quota) texto += " · " + Math.round((usage / quota) * 100) + "% del espacio de la app";
    } catch { /* sin estimación */ }
  }
  el.textContent = texto;
}

// ─── Tema fijo: interfaz clara, reproductor oscuro ───
function aplicarTema() {
  document.documentElement.dataset.tema = "claro";
  localStorage.removeItem("herencia-tema");
}

// ─── Eventos de la interfaz ───
document.querySelectorAll("[data-icono]").forEach((el) => {
  el.innerHTML = ICONOS[el.dataset.icono] || "";
});
document.querySelectorAll(".vista").forEach((boton) => {
  boton.onclick = () => {
    estado.vista = boton.dataset.vista;
    if (estado.vista !== "listas") estado.listaAbierta = null;
    pintar();
  };
});
$("busqueda").addEventListener("input", pintar);
$("orden").addEventListener("change", pintar);

const selector = $("selector-archivos");
$("btn-importar").onclick = () => selector.click();
$("btn-caratulas").onclick = buscarCaratulasFaltantes;
$("btn-importar-vacio").onclick = () => selector.click();
selector.addEventListener("change", () => {
  importar(selector.files);
  selector.value = "";
});
// Arrastrar y soltar, para probarla en la PC.
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) importar(e.dataTransfer.files);
});

$("barra-play").onclick = alternarPlay;
$("btn-play").onclick = alternarPlay;
$("barra-siguiente").onclick = () => siguiente(true);
$("btn-siguiente").onclick = () => siguiente(true);
$("btn-anterior").onclick = anterior;
$("barra-info").onclick = () => { $("reproductor").hidden = false; };
$("btn-cerrar-reproductor").onclick = () => { $("reproductor").hidden = true; };
$("btn-aleatorio").onclick = () => {
  estado.aleatorio = !estado.aleatorio;
  prepararSiguiente();
  pintarModo();
  guardarSesion();
};
$("btn-repetir").onclick = () => {
  estado.repetir = estado.repetir === "no" ? "todo" : estado.repetir === "todo" ? "una" : "no";
  prepararSiguiente();
  pintarModo();
  guardarSesion();
};
$("velo").onclick = cerrarHoja;
$("hoja-cancelar").onclick = cerrarHoja;

// Progreso: la barra dorada y el deslizador del reproductor completo.
let arrastrando = false;
const deslizador = $("rep-progreso");
deslizador.addEventListener("pointerdown", () => (arrastrando = true));
deslizador.addEventListener("pointerup", () => (arrastrando = false));
deslizador.addEventListener("input", () => {
  if (isFinite(audio.duration)) {
    audio.currentTime = (deslizador.value / 1000) * audio.duration;
  }
});
audio.addEventListener("timeupdate", () => {
  const duracion = audio.duration || 0;
  const fraccion = duracion ? audio.currentTime / duracion : 0;
  $("barra-progreso-relleno").style.width = fraccion * 100 + "%";
  if (!arrastrando) deslizador.value = Math.round(fraccion * 1000);
  $("rep-actual").textContent = formatearTiempo(audio.currentTime);
  if (duracion) $("rep-total").textContent = formatearTiempo(duracion);
  sincronizarLetra();
});
audio.addEventListener("play", pintarBotonesPlay);
document.addEventListener("pointerdown", () => {
  if (estado.desbloqueado || !audio.paused) return;
  if (audio.src) {
    audio.play().then(() => { estado.desbloqueado = true; audio.pause(); }).catch(() => {});
    return;
  }
  const silencio = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
  audio.src = silencio;
  audio.play().then(() => {
    estado.desbloqueado = true;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }).catch(() => {});
}, { capture: true });
audio.addEventListener("pause", () => { pintarBotonesPlay(); guardarSesion(); });
audio.addEventListener("ended", () => siguiente(false));
addEventListener("pagehide", guardarSesion);

// Controles de la pantalla de bloqueo y los auriculares.
if ("mediaSession" in navigator) {
  const acciones = {
    play: () => audio.play().catch(() => {}),
    pause: () => audio.pause(),
    nexttrack: () => siguiente(true),
    previoustrack: anterior,
    seekto: (detalle) => {
      if (detalle.seekTime != null) audio.currentTime = detalle.seekTime;
    },
  };
  for (const [nombre, manejador] of Object.entries(acciones)) {
    try { navigator.mediaSession.setActionHandler(nombre, manejador); }
    catch { /* acción no soportada en este iOS */ }
  }
}

// ─── Carátulas: solo YouTube ───
// La miniatura del vídeo que coincide, recortada a cuadrado y guardada
// en el teléfono. Usa una clave que Gothan guarda en su teléfono;
// nunca viaja en el código ni en el repo.
function normalizar(texto) {
  return (texto || "")
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\((official|audio|video|lyrics?|remaster(ed)?|hd|4k)[^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function puntosCoincidencia(cancion, titulo, artista, duracion) {
  const t = normalizar(cancion.titulo), tc = normalizar(titulo);
  const a = normalizar(cancion.artista), ac = normalizar(artista);
  let puntos = 0;
  if (t && tc === t) puntos += 50;
  else if (t && (tc.includes(t) || t.includes(tc))) puntos += 35;
  else {
    const palabras = new Set(t.split(" "));
    const comunes = tc.split(" ").filter((p) => palabras.has(p)).length;
    puntos += palabras.size ? Math.round(30 * comunes / palabras.size) : 0;
  }
  if (a && ac && (ac.includes(a) || a.includes(ac))) puntos += 30;
  else if (a && ac) {
    const palabras = new Set(a.split(" "));
    if (ac.split(" ").some((p) => palabras.has(p))) puntos += 15;
  }
  if (cancion.duracion && duracion) {
    const dif = Math.abs(cancion.duracion - duracion);
    if (dif <= 2) puntos += 20;
    else if (dif <= 5) puntos += 12;
    else if (dif <= 10) puntos += 5;
    else if (dif > 25) puntos -= 20;
  }
  return puntos;
}
function duracionISO8601(texto) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(texto || "");
  if (!m) return 0;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}
async function buscarYouTube(cancion) {
  const clave = localStorage.getItem("herencia-youtube-key");
  if (!clave) return null; // sin clave guardada todavía
  const q = encodeURIComponent(
    ((cancion.artista !== "Artista desconocido" ? cancion.artista + " " : "") + cancion.titulo).trim()
  );
  const base = "https://www.googleapis.com/youtube/v3/";
  const r1 = await fetch(base + "search?part=snippet&type=video&maxResults=8&q=" + q + "&key=" + clave);
  if (!r1.ok) throw new Error("YouTube rechazó la búsqueda (clave o cuota)");
  const ids = ((await r1.json()).items || []).map((i) => i.id.videoId).filter(Boolean);
  if (!ids.length) return [];
  const r2 = await fetch(base + "videos?part=snippet,contentDetails&id=" + ids.join(",") + "&key=" + clave);
  if (!r2.ok) throw new Error("YouTube no dio los detalles");
  return ((await r2.json()).items || [])
    .map((v) => {
      const duracion = duracionISO8601(v.contentDetails.duration);
      return {
        fuente: "YouTube",
        titulo: v.snippet.title,
        artista: v.snippet.channelTitle,
        album: "",
        mini: "https://i.ytimg.com/vi/" + v.id + "/mqdefault.jpg",
        imagen: "https://i.ytimg.com/vi/" + v.id + "/hqdefault.jpg",
        duracion,
        recortar: true, // la miniatura es 16:9 y la carátula, cuadrada
        puntos: puntosCoincidencia(cancion, v.snippet.title, v.snippet.channelTitle, duracion),
      };
    })
    .sort((x, y) => y.puntos - x.puntos);
}
async function descargarCaratula(candidata) {
  const respuesta = await fetch(candidata.imagen);
  if (!respuesta.ok) throw new Error("No se pudo bajar la imagen");
  const blob = await respuesta.blob();
  if (!candidata.recortar) return blob;
  // Recorte central cuadrado de la miniatura de YouTube.
  const bitmap = await createImageBitmap(blob);
  const lado = Math.min(bitmap.width, bitmap.height);
  const lienzo = document.createElement("canvas");
  lienzo.width = lienzo.height = Math.min(lado, 720);
  lienzo.getContext("2d").drawImage(
    bitmap, (bitmap.width - lado) / 2, (bitmap.height - lado) / 2,
    lado, lado, 0, 0, lienzo.width, lienzo.height
  );
  return new Promise((resolver) => lienzo.toBlob(resolver, "image/jpeg", 0.9));
}
// Si la carátula coincide (y el tiempo también), del mismo vídeo salen
// título y artista limpios: «Artista - Título» o canal Topic.
function metadatosDeVideo(candidata) {
  const canal = limpiarArtista(candidata.artista || "");
  const tituloVideo = limpiarTitulo(candidata.titulo || "");
  if (/\s-\s*topic$/i.test(candidata.artista || "") || /topic$/i.test(canal)) {
    return { titulo: tituloVideo, artista: canal.replace(/\s*-?\s*topic$/i, "").trim() };
  }
  const corte = tituloVideo.indexOf(" - ");
  if (corte > 0) {
    return {
      artista: limpiarArtista(tituloVideo.slice(0, corte)),
      titulo: limpiarTitulo(tituloVideo.slice(corte + 3)),
    };
  }
  return { titulo: tituloVideo, artista: canal.replace(/vevo$/i, "").trim() };
}
// Nombre que saldría del vídeo, o null si no toca tomarlo: nunca sobre
// un nombre editado a mano, y en automático solo si el tiempo coincide
// (5 s o menos). A mano se toma siempre, como pidió Gothan.
function nombreDesdeVideo(cancion, candidata, manual) {
  if (cancion.editado) return null;
  const difTiempo = cancion.duracion && candidata.duracion
    ? Math.abs(cancion.duracion - candidata.duracion) : 999;
  if (!manual && difTiempo > 5) return null;
  const meta = metadatosDeVideo(candidata);
  if (!meta.titulo) return null;
  if (!manual && (!meta.artista || meta.artista === "Artista desconocido")) return null;
  const titulo = meta.titulo;
  const artista = meta.artista || cancion.artista;
  if (titulo === cancion.titulo && artista === cancion.artista) return null;
  return { titulo, artista };
}
// Pone título y artista desde el vídeo guardando antes el nombre
// original, para poder deshacerlo desde el menú de la canción.
async function aplicarMetadatos(cancion, candidata, manual) {
  const meta = nombreDesdeVideo(cancion, candidata, manual);
  if (!meta) return false;
  if (!cancion.respaldo) {
    cancion.respaldo = { titulo: cancion.titulo, artista: cancion.artista };
  }
  cancion.titulo = meta.titulo;
  cancion.artista = meta.artista;
  const { caratula, archivo, ...metadatos } = cancion;
  await bdGuardar("canciones", metadatos);
  const enMemoria = estado.canciones.find((c) => c.id === cancion.id);
  if (enMemoria && enMemoria !== cancion) {
    enMemoria.titulo = cancion.titulo;
    enMemoria.artista = cancion.artista;
    enMemoria.respaldo = cancion.respaldo;
  }
  caratulasGeneradas.delete(cancion.id);
  return true;
}
async function aplicarCaratula(cancion, candidata, manual) {
  const blob = await descargarCaratula(candidata);
  await bdGuardar("caratulas", { id: cancion.id, caratula: blob });
  const enMemoria = estado.canciones.find((c) => c.id === cancion.id);
  if (enMemoria) enMemoria.caratula = blob;
  const nombrePuesto = await aplicarMetadatos(cancion, candidata, manual);
  estado.urlsCaratulas.delete(cancion.id);
  pintar();
  if (estado.actualId === cancion.id) pintarReproductor(cancionActual());
  return nombrePuesto;
}
function filaCandidata(cancion, candidata) {
  const boton = document.createElement("button");
  boton.className = "candidata";
  const img = document.createElement("img");
  img.src = candidata.mini;
  img.alt = "";
  const textos = document.createElement("span");
  const titulo = document.createElement("strong");
  titulo.textContent = candidata.titulo;
  const detalle = document.createElement("small");
  detalle.textContent = candidata.artista +
    (candidata.album ? " · " + candidata.album : "") +
    (candidata.duracion ? " · " + formatearTiempo(candidata.duracion) : "");
  const fuente = document.createElement("span");
  fuente.className = "versalitas dorado";
  fuente.textContent = candidata.fuente;
  textos.append(titulo, detalle);
  boton.append(img, textos, fuente);
  boton.onclick = async () => {
    cerrarHoja();
    try {
      const nombrePuesto = await aplicarCaratula(cancion, candidata, true);
      toast(nombrePuesto
        ? "Carátula y nombre puestos desde " + candidata.fuente + "."
        : "Carátula puesta desde " + candidata.fuente + ".");
    } catch {
      toast("No se pudo guardar esa carátula.");
    }
  };
  return boton;
}
async function abrirHojaCaratula(cancion) {
  $("hoja-titulo").textContent = "Carátula de «" + cancion.titulo + "»";
  const caja = $("hoja-acciones");
  caja.innerHTML = "";
  const estadoTexto = document.createElement("p");
  estadoTexto.className = "nota";
  estadoTexto.textContent = "Buscando en YouTube…";
  caja.appendChild(estadoTexto);
  $("velo").hidden = false;
  $("hoja").hidden = false;
  let deYT = null;
  try {
    deYT = await buscarYouTube(cancion);
  } catch (error) {
    estadoTexto.textContent = error.message;
    return;
  }
  if (deYT === null) {
    // Primera vez: pedir la clave y guardarla solo en el teléfono.
    estadoTexto.textContent = "YouTube pide una clave gratuita de Google Cloud " +
      "(YouTube Data API v3), restringida a gothan15.github.io/*. " +
      "Pégala aquí: queda guardada solo en tu teléfono.";
    const entrada = document.createElement("input");
    entrada.type = "password";
    entrada.placeholder = "Clave de YouTube";
    entrada.className = "entrada-clave";
    const guardar = document.createElement("button");
    guardar.className = "hoja-accion";
    guardar.textContent = "Guardar clave y buscar";
    guardar.onclick = async () => {
      if (!entrada.value.trim()) return;
      localStorage.setItem("herencia-youtube-key", entrada.value.trim());
      abrirHojaCaratula(cancion);
    };
    caja.append(entrada, guardar);
    return;
  }
  estadoTexto.remove();
  if (!deYT.length) {
    const nota = document.createElement("p");
    nota.className = "nota";
    nota.textContent = "YouTube no encontró esta canción con ese nombre.";
    caja.appendChild(nota);
    return;
  }
  for (const c of deYT.slice(0, 6)) caja.appendChild(filaCandidata(cancion, c));
}
// Botón «Carátulas»: rellena en lote desde YouTube solo coincidencias
// seguras; las dudosas quedan para elegir a mano desde cada canción.
// También recoge el nombre de las que ya tienen carátula pero siguen
// con artista desconocido (las de antes de que existieran los
// metadatos de YouTube), sin volver a bajar la imagen.
async function buscarCaratulasFaltantes() {
  const sinCaratula = estado.canciones.filter((c) => !c.caratula);
  const sinNombre = estado.canciones.filter((c) =>
    c.caratula && !c.editado && !c.respaldo &&
    (!c.artista || c.artista === "Artista desconocido"));
  if (!sinCaratula.length && !sinNombre.length) {
    toast("Todas tus canciones ya tienen carátula y nombre.");
    return;
  }
  if (!localStorage.getItem("herencia-youtube-key")) {
    toast("Falta tu clave de YouTube: menú de una canción → Buscar carátula en YouTube.");
    return;
  }
  toast("Buscando en YouTube para " +
    (sinCaratula.length + sinNombre.length) + " canciones…");
  let puestas = 0, nombres = 0, dudosas = 0;
  for (const cancion of sinCaratula) {
    let puesta = false;
    try {
      const deYT = await buscarYouTube(cancion) || [];
      if (deYT.length && deYT[0].puntos >= 55) {
        await aplicarCaratula(cancion, deYT[0]);
        puesta = true;
      }
    } catch { /* sin red, clave o cuota: queda para elegir a mano */ }
    if (puesta) puestas++; else dudosas++;
  }
  for (const cancion of sinNombre) {
    let puesto = false;
    try {
      const deYT = await buscarYouTube(cancion) || [];
      // En automático el nombre solo se toma si el tiempo coincide;
      // eso lo exige aplicarMetadatos con manual en falso.
      if (deYT.length && deYT[0].puntos >= 55) {
        puesto = await aplicarMetadatos(cancion, deYT[0], false);
      }
    } catch { /* sin red, clave o cuota: queda para elegir a mano */ }
    if (puesto) nombres++; else dudosas++;
  }
  if (nombres) pintar();
  const partes = [];
  if (puestas) partes.push(puestas + " carátulas puestas");
  if (nombres) partes.push(nombres + " nombres puestos");
  toast((partes.length ? partes.join(" y ") : "Nada nuevo") +
    (dudosas ? "; " + dudosas + " sin coincidencia segura (menú de cada canción → Buscar carátula en YouTube)." : "."));
}

// ─── Letra sincronizada: LRCLIB, guardada en el teléfono ───
// LRCLIB es una base de letras abierta: sin cuenta, sin clave y con
// permiso para webs como esta. Devuelve la letra con marcas de tiempo
// (formato LRC) y la plana; la que se consiga queda en IndexedDB y
// funciona sin conexión, igual que las carátulas.
function datosBusquedaLetra(cancion) {
  let titulo = limpiarTitulo(cancion.titulo).replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  let artista = limpiarArtista(cancion.artista);
  // Descargas de YouTube: «Artista - Título» metido en el título.
  if ((!artista || artista === "Artista desconocido") && titulo.includes(" - ")) {
    const partes = titulo.split(" - ");
    artista = partes.shift().trim();
    titulo = partes.join(" - ").trim();
  }
  return { titulo, artista: artista === "Artista desconocido" ? "" : artista };
}
async function pedirLRCLIB(ruta) {
  const respuesta = await fetch("https://lrclib.net/api/" + ruta);
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error("LRCLIB " + respuesta.status);
  return respuesta.json();
}
async function buscarLetraLRCLIB(cancion) {
  const { titulo, artista } = datosBusquedaLetra(cancion);
  if (artista && titulo) {
    const exacta = await pedirLRCLIB("get?" + new URLSearchParams({
      artist_name: artista, track_name: titulo,
      ...(cancion.duracion ? { duration: Math.round(cancion.duracion) } : {}),
    }));
    if (exacta && (exacta.syncedLyrics || exacta.plainLyrics)) return exacta;
  }
  const candidatas = await pedirLRCLIB("search?" + new URLSearchParams({
    track_name: titulo, ...(artista ? { artist_name: artista } : {}),
  })) || [];
  const mejor = mejorCandidataLetra(cancion, candidatas);
  if (mejor) return mejor;
  // Último intento: búsqueda libre, como la de «Otra versión».
  const libres = await pedirLRCLIB(
    "search?q=" + encodeURIComponent((artista + " " + titulo).trim())) || [];
  return mejorCandidataLetra(cancion, libres);
}
function mejorCandidataLetra(cancion, candidatas) {
  let mejor = null, mejoresPuntos = 49; // por debajo de 50 no se fía
  for (const c of candidatas) {
    if (!c.syncedLyrics && !c.plainLyrics) continue;
    let puntos = puntosCoincidencia(cancion, c.trackName, c.artistName, c.duration);
    if (c.syncedLyrics) puntos += 10; // la sincronizada vale más
    if (puntos > mejoresPuntos) { mejoresPuntos = puntos; mejor = c; }
  }
  return mejor;
}
function parsearLRC(texto) {
  const lineas = [];
  for (const cruda of (texto || "").split("\n")) {
    const marcas = [...cruda.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!marcas.length) continue;
    const contenido = cruda.replace(/\[\d+:\d+(?:\.\d+)?\]/g, "").trim();
    for (const m of marcas) {
      lineas.push({ t: Number(m[1]) * 60 + Number(m[2]), texto: contenido || "♪" });
    }
  }
  return lineas.sort((x, y) => x.t - y.t);
}
function pintarLetra(registro) {
  const caja = $("letra-lineas");
  caja.innerHTML = "";
  estado.letra.lineas = [];
  estado.letra.indice = -1;
  if (!registro) {
    $("letra-fuente").textContent = "Letra · sin resultado";
    caja.innerHTML = '<p class="letra-estado">No apareció en LRCLIB. Prueba «Otra versión» para buscarla a mano: a veces el título trae el artista pegado o es un remix.</p>';
    return;
  }
  $("letra-fuente").textContent =
    "Letra · " + (registro.sincronizada ? "sincronizada" : "plana") + " · LRCLIB";
  if (registro.sincronizada) {
    estado.letra.lineas = parsearLRC(registro.sincronizada);
    for (const linea of estado.letra.lineas) {
      const p = document.createElement("p");
      p.className = "letra-linea";
      p.textContent = linea.texto;
      p.onclick = () => {
        audio.currentTime = linea.t;
        if (audio.paused) audio.play().catch(() => {});
      };
      caja.appendChild(p);
    }
    sincronizarLetra(true);
  } else {
    const p = document.createElement("p");
    p.className = "letra-plana";
    p.textContent = registro.plana || "";
    caja.appendChild(p);
  }
}
async function guardarYAplicarLetra(cancion, resultado) {
  const registro = {
    id: cancion.id,
    sincronizada: resultado.syncedLyrics || null,
    plana: resultado.plainLyrics || null,
    tituloFuente: resultado.trackName || "",
    artistaFuente: resultado.artistName || "",
  };
  await bdGuardar("letras", registro);
  if (estado.actualId === cancion.id) pintarLetra(registro);
  return registro;
}
async function cargarLetra(cancion) {
  estado.letra.id = cancion.id;
  const guardada = await bdUna("letras", cancion.id).catch(() => null);
  if (guardada) { estado.letra.cargada = true; pintarLetra(guardada); return; }
  $("letra-fuente").textContent = "Letra · buscando…";
  $("letra-lineas").innerHTML = '<p class="letra-estado">Buscando en LRCLIB…</p>';
  try {
    const resultado = await buscarLetraLRCLIB(cancion);
    if (estado.letra.id !== cancion.id) return; // cambió de canción
    estado.letra.cargada = Boolean(resultado);
    if (resultado) await guardarYAplicarLetra(cancion, resultado);
    else pintarLetra(null);
  } catch (error) {
    if (estado.letra.id !== cancion.id) return;
    estado.letra.cargada = false;
    $("letra-fuente").textContent = "Letra · sin conexión (" + error.name + ")";
    $("letra-lineas").innerHTML = '<p class="letra-estado">No se pudo consultar LRCLIB. Con conexión, cierra y abre la letra para reintentar.</p>';
  }
}
function alternarLetra() {
  estado.letra.abierta = !estado.letra.abierta;
  $("letra").hidden = !estado.letra.abierta;
  $("reproductor").classList.toggle("con-letra", estado.letra.abierta);
  $("btn-letra").classList.toggle("pill-solida", estado.letra.abierta);
  const cancion = cancionActual();
  if (estado.letra.abierta && cancion &&
      (estado.letra.id !== cancion.id || !estado.letra.cargada)) {
    cargarLetra(cancion);
  } else if (estado.letra.abierta) {
    sincronizarLetra(true);
  }
}
// Otra versión: candidatas de LRCLIB para elegir a mano, como carátulas.
async function abrirHojaLetra() {
  const cancion = cancionActual();
  if (!cancion) return;
  const { titulo, artista } = datosBusquedaLetra(cancion);
  const consulta = prompt("Buscar letra de…", (artista ? artista + " - " : "") + titulo);
  if (!consulta || !consulta.trim()) return;
  toast("Buscando versiones en LRCLIB…");
  let candidatas = [];
  try {
    candidatas = await pedirLRCLIB("search?q=" + encodeURIComponent(consulta.trim())) || [];
  } catch { toast("No se pudo consultar LRCLIB."); return; }
  candidatas = candidatas.filter((c) => c.syncedLyrics || c.plainLyrics).slice(0, 8);
  if (!candidatas.length) { toast("LRCLIB no tiene esa letra."); return; }
  abrirHoja("Versiones de la letra", candidatas.map((c) => ({
    texto: c.trackName + " — " + c.artistName + " · " +
      formatearTiempo(c.duration) + (c.syncedLyrics ? " · sincronizada" : " · plana"),
    hacer: async () => {
      estado.letra.id = cancion.id;
      estado.letra.cargada = true;
      await guardarYAplicarLetra(cancion, c);
      toast("Letra guardada en el teléfono.");
    },
  })));
}
function sincronizarLetra(forzar) {
  const { lineas } = estado.letra;
  if (!estado.letra.abierta || !lineas.length || $("reproductor").hidden) return;
  const ahora = audio.currentTime + 0.15;
  let indice = -1;
  for (let i = 0; i < lineas.length; i++) {
    if (lineas[i].t <= ahora) indice = i; else break;
  }
  if (indice === estado.letra.indice && !forzar) return;
  estado.letra.indice = indice;
  const caja = $("letra-lineas");
  [...caja.children].forEach((el, i) => el.classList.toggle("activa", i === indice));
  // Si Gothan está leyendo con el dedo, no pelearle el scroll.
  if (indice >= 0 && Date.now() > estado.letra.scrollManualHasta) {
    caja.children[indice]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}
$("btn-letra").onclick = alternarLetra;
$("btn-letra-otra").onclick = abrirHojaLetra;
$("letra-lineas").addEventListener("touchmove", () => {
  estado.letra.scrollManualHasta = Date.now() + 4000;
}, { passive: true });

// ─── Gesto de atrás: deslizar desde el borde izquierdo ───
// Como en iOS: la capa de arriba sigue al dedo y, si el deslizamiento
// pasa del umbral, se vuelve atrás (reproductor, hoja, lista abierta
// o vista, en ese orden). Si no llega, la capa regresa a su sitio.
function capaSuperior() {
  if (!$("hoja").hidden) return $("hoja");
  if (!$("reproductor").hidden) return $("reproductor");
  return document.querySelector("main");
}
function hayAtras() {
  return !$("hoja").hidden || !$("reproductor").hidden ||
    Boolean(estado.listaAbierta) || estado.vista !== "biblioteca";
}
function irAtras() {
  if (!$("hoja").hidden) { cerrarHoja(); return; }
  if (!$("reproductor").hidden) { $("reproductor").hidden = true; return; }
  if (estado.listaAbierta) { estado.listaAbierta = null; pintar(); return; }
  if (estado.vista !== "biblioteca") {
    estado.vista = "biblioteca";
    document.querySelectorAll(".vista").forEach((b) =>
      b.classList.toggle("activa", b.dataset.vista === "biblioteca"));
    pintar();
  }
}
(function gestoAtras() {
  let inicioX = null, inicioY = null, capa = null, dx = 0;
  document.addEventListener("touchstart", (e) => {
    const toque = e.touches[0];
    if (toque.clientX > 28 || !hayAtras()) return; // solo desde el borde
    inicioX = toque.clientX;
    inicioY = toque.clientY;
    dx = 0;
    capa = capaSuperior();
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (inicioX === null || !capa) return;
    const toque = e.touches[0];
    dx = toque.clientX - inicioX;
    const dy = Math.abs(toque.clientY - inicioY);
    if (dx <= 0 || dy > dx * 1.4) return; // gesto vertical: no es atrás
    e.preventDefault();
    capa.classList.add("arrastrando");
    capa.style.transform = "translateX(" + dx + "px)";
    capa.style.opacity = String(Math.max(0.55, 1 - dx / 500));
  }, { passive: false });
  const soltar = () => {
    if (inicioX === null || !capa) return;
    const completar = dx > 80;
    capa.classList.remove("arrastrando");
    capa.style.transition = "transform 240ms cubic-bezier(0.22,1,0.36,1), opacity 240ms ease";
    capa.style.transform = completar ? "translateX(100%)" : "";
    capa.style.opacity = completar ? "0" : "";
    const capaSuelta = capa;
    setTimeout(() => {
      capaSuelta.style.transition = "";
      capaSuelta.style.transform = "";
      capaSuelta.style.opacity = "";
      if (completar) irAtras();
    }, 240);
    inicioX = inicioY = null;
    capa = null;
    dx = 0;
  };
  document.addEventListener("touchend", soltar, { passive: true });
  document.addEventListener("touchcancel", soltar, { passive: true });
})();

// ─── Arranque ───
aplicarTema();
pintarBotonesPlay();
cargar().then(restaurarSesion).then(pintar);

// Service worker: la app abre sin conexión tras la primera visita.
if ("serviceWorker" in navigator) {
  addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").then((registro) => registro.update()).catch(() => {});
  let recargando = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (recargando) return;
    recargando = true;
    location.reload();
  });
  });
}
