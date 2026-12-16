// Herencia · Música — reproductor local para iPhone (PWA).
// Las canciones viven en IndexedDB dentro del teléfono: sin servidor,
// sin cuenta y sin conexión una vez importadas. El audio va siempre
// por el elemento <audio> nativo, que es lo que iOS deja seguir
// sonando con la pantalla bloqueada.

"use strict";

// ─── Iconos SVG (sin emojis, en el tono de la casa) ───
const ICONOS = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pausa: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  siguiente: '<svg viewBox="0 0 24 24"><path d="M6 6l8.5 6L6 18zM16 6h2v12h-2z"/></svg>',
  anterior: '<svg viewBox="0 0 24 24"><path d="M18 6l-8.5 6L18 18zM6 6h2v12H6z"/></svg>',
  aleatorio: '<svg viewBox="0 0 24 24"><path d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>',
  repetir: '<svg viewBox="0 0 24 24"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg>',
  corazon: '<svg viewBox="0 0 24 24"><path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.31C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z"/></svg>',
  corazonLleno: '<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
  puntos: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
};

// Carátula por defecto: carbón con la inicial dorada, como la marca.
const CARATULA_DEFECTO =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
      '<rect width="400" height="400" fill="#252629"/>' +
      '<rect x="14" y="14" width="372" height="372" fill="none" stroke="#C09A3B" stroke-width="3"/>' +
      '<text x="200" y="258" font-family="Georgia,serif" font-size="190" font-weight="700" fill="#C09A3B" text-anchor="middle">H</text>' +
      "</svg>"
  );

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
  repetir: "no",        // no | todo | una
  urlActual: null,      // objectURL del audio en curso
  urlsCaratulas: new Map(),
  archivos: new Map(),  // id -> Blob de audio, listo para sonar al instante
  urlsAudio: new Map(), // id -> objectURL ya creado
};

const $ = (id) => document.getElementById(id);
const audio = $("audio");

// ─── IndexedDB: metadatos, archivos y listas por separado ───
function abrirBD() {
  return new Promise((resolver, rechazar) => {
    const peticion = indexedDB.open("herencia-musica", 2);
    peticion.onupgradeneeded = (evento) => {
      const bd = peticion.result;
      if (evento.oldVersion < 1) {
        bd.createObjectStore("canciones", { keyPath: "id" });
        bd.createObjectStore("listas", { keyPath: "id" });
      }
      if (evento.oldVersion < 2) {
        // Migración v1 -> v2: el archivo y la carátula salen del registro
        // de la canción a su propio almacén, sin perder la biblioteca.
        const archivos = bd.createObjectStore("archivos", { keyPath: "id" });
        const canciones = peticion.transaction.objectStore("canciones");
        canciones.openCursor().onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          const cancion = cursor.value;
          if (cancion.archivo || cancion.caratula) {
            archivos.put({
              id: cancion.id,
              archivo: cancion.archivo || null,
              caratula: cancion.caratula || null,
            });
            delete cancion.archivo;
            delete cancion.caratula;
            cursor.update(cancion);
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
function urlCaratula(cancion) {
  if (!cancion.caratula) return CARATULA_DEFECTO;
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
      titulo: meta.titulo || (partes.length > 1 ? partes.slice(1).join(" - ") : sinExtension),
      artista: meta.artista || (partes.length > 1 ? partes[0] : "Artista desconocido"),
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
    await bdGuardar("archivos", { id: cancion.id, archivo, caratula });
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
  document.querySelectorAll(".vista").forEach((b) =>
    b.classList.toggle("activa", b.dataset.vista === estado.vista)
  );
  const contenido = $("contenido");
  const hayCanciones = estado.canciones.length > 0;
  $("vacio").hidden = hayCanciones;
  contenido.innerHTML = "";

  if (estado.vista === "listas" && !estado.listaAbierta) {
    $("resumen").textContent = estado.listas.length
      ? estado.listas.length + (estado.listas.length === 1 ? " lista" : " listas")
      : "Aún no hay listas";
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
      sonar.innerHTML = ICONOS.play;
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
  $("resumen").textContent = hayCanciones ? resumen : "";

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
    principal.className = "fila";
    principal.style.borderBottom = "0";
    principal.style.padding = "0";
    principal.style.flex = "1";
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
      estado.archivos.delete(cancion.id);
      estado.urlsAudio.delete(cancion.id);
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
  await reproducirEn(indice);
}
function urlAudio(id, archivo) {
  if (!estado.urlsAudio.has(id)) {
    estado.urlsAudio.set(id, URL.createObjectURL(archivo));
  }
  return estado.urlsAudio.get(id);
}
function sonar(id, archivo) {
  estado.urlActual = urlAudio(id, archivo);
  audio.src = estado.urlActual;
  // Sesión de audio de reproducción: suena aunque el interruptor de
  // silencio esté puesto y iOS la trata como música de verdad.
  if (navigator.audioSession) {
    try { navigator.audioSession.type = "playback"; } catch { /* sin soporte */ }
  }
  // play() se llama en el acto, dentro del gesto del toque: si antes
  // se espera a IndexedDB, iOS lo rechaza y la canción no arranca.
  audio.play().catch(() =>
    toast("iOS frenó el arranque: toca el botón de reproducir de abajo.")
  );
  pintarReproductor(cancionActual());
  pintar();
  guardarSesion();
}
async function reproducirEn(indice) {
  if (indice < 0 || indice >= estado.cola.length) return;
  const id = estado.cola[indice];
  estado.indice = indice;
  estado.actualId = id;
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
    do { destino = Math.floor(Math.random() * estado.cola.length); }
    while (destino === estado.indice);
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
  $("rep-album").textContent = c.album || "Herencia · Música";
  const caratulaRep = $("rep-caratula");
  if (caratulaRep.src !== urlCaratula(c)) {
    caratulaRep.src = urlCaratula(c);
    caratulaRep.classList.remove("cambio");
    void caratulaRep.offsetWidth; // reinicia la animación de cambio
    caratulaRep.classList.add("cambio");
  }
  $("rep-total").textContent = formatearTiempo(c.duracion || audio.duration);
  pintarBotonesPlay();
  pintarModo();
  // Pantalla de bloqueo: título, artista, carátula y controles.
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
      title: c.titulo,
      artist: c.artista,
      album: c.album || "Herencia",
        artwork: [{ src: urlCaratula(c), sizes: "512x512" }],
      });
    } catch { /* carátula no aceptada: el resto sigue */ }
  }
}
function pintarBotonesPlay() {
  document.body.classList.toggle("sonando", !audio.paused);
  const icono = audio.paused ? ICONOS.play : ICONOS.pausa;
  $("barra-play").innerHTML = icono;
  $("btn-play").innerHTML = icono;
  if ("mediaSession" in navigator) {
    navigator.mediaSession.playbackState = audio.paused ? "paused" : "playing";
  }
}
function pintarModo() {
  $("btn-aleatorio").classList.toggle("activo", estado.aleatorio);
  $("btn-repetir").classList.toggle("activo", estado.repetir !== "no");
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
    }));
  } catch { /* almacenamiento lleno: no es grave */ }
}
async function restaurarSesion() {
  try {
    const sesion = JSON.parse(localStorage.getItem("herencia-sesion") || "null");
    if (!sesion || !sesion.cola || !sesion.cola.length) return;
    estado.cola = sesion.cola.filter((id) => estado.canciones.some((c) => c.id === id));
    estado.aleatorio = !!sesion.aleatorio;
    estado.repetir = sesion.repetir || "no";
    if (!estado.cola.length) return;
    estado.indice = Math.min(Math.max(sesion.indice || 0, 0), estado.cola.length - 1);
    estado.actualId = estado.cola[estado.indice];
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
  } catch { /* sesión corrupta: se empieza de cero */ }
}

// ─── Carga inicial ───
async function cargar() {
  const [canciones, listas, archivos] = await Promise.all([
    bdTodas("canciones"), bdTodas("listas"), bdTodas("archivos"),
  ]);
  // Referencias a los Blob en memoria (no cargan el audio entero):
  // permiten que play() ocurra dentro del gesto del toque.
  estado.archivos = new Map(
    archivos.filter((a) => a.archivo).map((a) => [a.id, a.archivo])
  );
  const caratulas = new Map(archivos.map((a) => [a.id, a.caratula]));
  estado.canciones = canciones.map((c) => ({
    ...c,
    caratula: caratulas.get(c.id) || c.caratula || null,
  }));
  estado.listas = listas;
  pintar();
  pintarAlmacenamiento();
}
async function pintarAlmacenamiento() {
  const el = $("almacenamiento");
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

// ─── Tema claro/oscuro (por defecto sigue al sistema, como el panel) ───
function aplicarTema() {
  const guardado = localStorage.getItem("herencia-tema");
  if (guardado) document.documentElement.dataset.tema = guardado;
  else delete document.documentElement.dataset.tema;
}
$("btn-tema").onclick = () => {
  const oscuroAhora =
    document.documentElement.dataset.tema === "oscuro" ||
    (!document.documentElement.dataset.tema &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  localStorage.setItem("herencia-tema", oscuroAhora ? "claro" : "oscuro");
  aplicarTema();
};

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
  pintarModo();
  guardarSesion();
};
$("btn-repetir").onclick = () => {
  estado.repetir = estado.repetir === "no" ? "todo" : estado.repetir === "todo" ? "una" : "no";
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
});
audio.addEventListener("play", pintarBotonesPlay);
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

// ─── Arranque ───
aplicarTema();
pintarBotonesPlay();
cargar().then(restaurarSesion).then(pintar);

// Service worker: la app abre sin conexión tras la primera visita.
if ("serviceWorker" in navigator) {
  addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
