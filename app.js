// Acervo: libros y discos guardados en data/*.json dentro del repositorio.
const $ = (s) => document.querySelector(s);

const COLECCIONES = {
  libros: {
    archivo: "data/libros.json",
    nombre: "libro",
    etiquetaCodigo: "ISBN, o título (y año) si no tiene código",
    extra: { campo: "estado", todos: "Cualquier estado", opciones: ["Pendiente", "Leyendo", "Leído"] },
    campos: [
      ["titulo", "Título", "ancho"],
      ["autor", "Autor", "ancho"],
      ["puntuacion", "Tu puntuación", "ancho", "estrellas"],
      ["editorial", "Editorial"],
      ["anio", "Año"],
      ["isbn", "ISBN"],
      ["paginas", "Páginas"],
      ["genero", "Género"],
      ["saga", "Saga o colección (si es parte de una)", "ancho"],
      ["estado", "Estado", "", ["Pendiente", "Leyendo", "Leído"]],
      ["ubicacion", "Espacio de la casa", "ancho"],
      ["portada", "Portada", "oculto"],
      ["notas", "Notas", "ancho", "textarea"],
    ],
    autor: (x) => x.autor,
  },
  discos: {
    archivo: "data/discos.json",
    nombre: "disco",
    etiquetaCodigo: "Código de barras, o artista y álbum",
    extra: { campo: "formato", todos: "Todos los formatos", opciones: ["Vinilo", "CD", "Casete", "Single", "Otro"] },
    campos: [
      ["titulo", "Álbum", "ancho"],
      ["artista", "Artista", "ancho"],
      ["puntuacion", "Tu puntuación", "ancho", "estrellas"],
      ["anio", "Año"],
      ["sello", "Sello"],
      ["formato", "Formato", "", ["Vinilo", "CD", "Casete", "Single", "Otro"]],
      ["genero", "Género"],
      ["codigo", "Código de barras"],
      ["ubicacion", "Espacio de la casa"],
      ["portada", "Portada", "oculto"],
      ["notas", "Notas", "ancho", "textarea"],
    ],
    autor: (x) => x.artista,
  },
};

const estado = { vista: localStorage.getItem("bib-vista-libros") || "grid", col: "libros", datos: { libros: [], discos: [] }, sha: {}, base: { libros: [], discos: [] }, editando: null };

// ---------- Configuración (repositorio + token, solo en este navegador) ----------
function repoPorDefecto() {
  const h = location.hostname.match(/^([^.]+)\.github\.io$/);
  const repo = location.pathname.split("/").filter(Boolean)[0];
  return h ? `${h[1]}/${repo || h[1] + ".github.io"}` : "";
}
const cfg = {
  get repo() { return localStorage.getItem("bib-repo") || repoPorDefecto(); },
  get token() { return localStorage.getItem("bib-token") || ""; },
};

// ---------- Carga y guardado ----------
const PREFIJO = { libros: "l-", discos: "d-" };
// Cada colección solo puede contener lo suyo (evita mezclar libros y discos)
function limpiar(col, lista) {
  return (Array.isArray(lista) ? lista : []).filter((x) => x && String(x.id || "").startsWith(PREFIJO[col]));
}
async function cargar(col) {
  const datos = await leerDeGitHub(col).catch(() => null) ?? await leerPublicado(col);
  estado.datos[col] = limpiar(col, datos);
  estado.base[col] = structuredClone(estado.datos[col]);
}
// Directo del repositorio: lo recién guardado se ve al momento (la copia publicada tarda minutos)
async function leerDeGitHub(col) {
  if (!cfg.repo) return null;
  const cab = { Accept: "application/vnd.github.raw+json" };
  if (cfg.token) cab.Authorization = `Bearer ${cfg.token}`;
  const r = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/${COLECCIONES[col].archivo}?t=${Date.now()}`,
    { headers: cab, cache: "no-store", signal: AbortSignal.timeout?.(6000) });
  const j = r.ok ? await r.json() : null;
  return Array.isArray(j) ? j : null;
}
async function leerPublicado(col) {
  const r = await fetch(COLECCIONES[col].archivo + "?t=" + Date.now()).catch(() => null);
  return r?.ok ? r.json() : [];
}

// Junta mis cambios con lo que haya en GitHub (otro aparato pudo guardar entre medias):
// solo se aplica, dato a dato, lo que YO añadí, cambié o borré respecto a lo que cargué; lo demás se respeta.
const igualDato = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function fusionar(base, mio, remoto) {
  const porId = (l) => new Map(l.map((x) => [x.id, x]));
  const B = porId(base), M = porId(mio), R = porId(remoto);
  for (const [id, x] of M) {
    const antes = B.get(id), alli = R.get(id);
    if (antes && igualDato(antes, x)) continue;                 // no lo he tocado
    if (!antes || !alli) { R.set(id, structuredClone(x)); continue; }
    const junto = { ...alli };
    for (const k of new Set([...Object.keys(antes), ...Object.keys(x)])) {
      if (igualDato(antes[k], x[k])) continue;
      if (x[k] === undefined) delete junto[k]; else junto[k] = x[k];
    }
    R.set(id, junto);
  }
  for (const id of B.keys()) if (!M.has(id)) R.delete(id);      // borrados
  return [...R.values()];
}
// La versión viva de un elemento: al guardar, la lista se renueva y una ficha abierta puede tener una copia vieja
const vivo = (col, x) => estado.datos[col].find((y) => y.id === x?.id);
const desdeB64 = (t) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

function b64(texto) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(texto)));
}

async function guardarEnGitHub(col, mensaje) {
  const { archivo } = COLECCIONES[col];
  const url = `https://api.github.com/repos/${cfg.repo}/contents/${archivo}`;
  const cab = { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json" };
  for (let intento = 0; intento < 4; intento++) {
    const actual = await fetch(url + "?t=" + Date.now(), { headers: cab, cache: "no-store" });
    let remoto = [];
    if (actual.ok) {
      const j = await actual.json();
      estado.sha[col] = j.sha;
      if (j.content) remoto = limpiar(col, JSON.parse(desdeB64(j.content)));
      else { // GitHub no incluye el contenido si el archivo es grande: se pide aparte
        const entero = await leerDeGitHub(col);
        if (!entero) throw new Error("no se pudo leer la lista actual");
        remoto = limpiar(col, entero);
      }
    } else if (actual.status !== 404) throw new Error((await actual.json().catch(() => ({}))).message || actual.status);
    const enviado = structuredClone(limpiar(col, estado.datos[col]));
    const final = fusionar(estado.base[col] || [], enviado, remoto);
    const r = await fetch(url, { method: "PUT", headers: cab, body: JSON.stringify({
      message: mensaje, content: b64(JSON.stringify(final, null, 2) + "\n"), sha: estado.sha[col],
    }) });
    if ((r.status === 409 || r.status === 422) && intento < 3) { await new Promise((ok) => setTimeout(ok, 800)); continue; } // alguien guardó a la vez
    if (!r.ok) throw new Error((await r.json()).message || r.status);
    estado.sha[col] = (await r.json()).content.sha;
    estado.datos[col] = fusionar(enviado, estado.datos[col], final); // lo editado mientras se guardaba no se pierde
    estado.base[col] = structuredClone(final);
    if (col === estado.col) pintar();
    return;
  }
  throw new Error("Otra persona estaba guardando a la vez. Vuelve a intentarlo.");
}

// Copia de seguridad en este aparato de lo que aún no está en GitHub
function apuntarPendiente(col) {
  const clave = "bib-pendiente-" + col;
  try {
    if (igualDato(estado.base[col], estado.datos[col])) localStorage.removeItem(clave);
    else localStorage.setItem(clave, JSON.stringify({ base: estado.base[col], datos: estado.datos[col] }));
  } catch {}
}
let colaGuardado = Promise.resolve();
function persistir(mensaje, col = estado.col, callado = false) {
  if (!cfg.token || !cfg.repo) {
    avisar("Guardado solo en esta pantalla. Añade un token en ⚙️ Ajustes para guardarlo en GitHub.");
    return Promise.resolve();
  }
  apuntarPendiente(col); // antes de enviar: si se recarga o se cierra a medias, no se pierde
  // de uno en uno, para que dos guardados no se pisen
  colaGuardado = colaGuardado.then(async () => {
    try {
      if (!igualDato(estado.base[col], estado.datos[col])) await guardarEnGitHub(col, mensaje);
      if (!callado) avisar("Guardado ✓");
    } catch (e) {
      avisar(explicarError(e.message), 12000);
    }
    apuntarPendiente(col);
  });
  return colaGuardado;
}

function explicarError(m = "") {
  if (/not accessible|403|Resource not accessible/i.test(m))
    return "Tu clave de GitHub no tiene permiso para guardar. Crea una nueva con acceso a este repositorio y «Contents: Read and write», y pégala en ⚙️. Lo que has añadido está a salvo en este aparato y se subirá entonces.";
  if (/Bad credentials|401/i.test(m))
    return "La clave de GitHub no es válida o ha caducado. Crea una nueva y pégala en ⚙️. Lo añadido está a salvo en este aparato.";
  if (/Not Found|404/i.test(m))
    return "No encuentro el repositorio. Revisa en ⚙️ que «usuario/repositorio» esté bien. Lo añadido está a salvo en este aparato.";
  return "No se pudo guardar (" + m + "). Lo añadido está a salvo en este aparato y se subirá en cuanto funcione.";
}

// Sube lo que quedó pendiente en este aparato
async function subirPendientes() {
  if (!cfg.token || !cfg.repo) return;
  for (const col of Object.keys(COLECCIONES)) {
    if (localStorage.getItem("bib-pendiente-" + col)) await persistir("Subir cambios pendientes", col, true);
  }
}

// ---------- Pintar la lista ----------
function texto(x) {
  return Object.values(x).join(" ").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

// Deslizador para agrandar o achicar las portadas de la cuadrícula (se recuerda por sección)
function ajustarTamano() {
  const caja = $("#tamano"), rango = $("#rango-tamano"), lista = $("#lista");
  const enGrid = estado.vista !== "estante" && estado.vista !== "anillo";
  caja.hidden = false;
  caja.classList.toggle("solo-boton", !enGrid);
  const guardado = +localStorage.getItem("bib-tam-" + estado.col);
  const porDefecto = Math.round(Math.min(230, (innerWidth - 50) / 2));
  rango.value = guardado || porDefecto;
  pintarRango();
  if (enGrid && guardado) lista.style.setProperty("--col", guardado + "px");
  else lista.style.removeProperty("--col");
}
// parte recorrida en blanco, resto en gris
function pintarRango() {
  const r = $("#rango-tamano");
  r.style.setProperty("--p", (r.value - r.min) / (r.max - r.min));
}
$("#rango-tamano").addEventListener("input", (e) => {
  pintarRango();
  $("#lista").style.setProperty("--col", e.target.value + "px");
  localStorage.setItem("bib-tam-" + estado.col, e.target.value);
});

function pintar() {
  const def = COLECCIONES[estado.col];
  const q = $("#buscar").value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
  const gen = $("#filtro-genero").value;
  const ext = $("#filtro-extra").value;
  const orden = $("#orden").value;

  const f = estado.filtros;
  let items = enModo(estado.col).filter((x) => (!estado.espacio || espacioDe(x) === estado.espacio) &&
    (!q || texto(x).includes(q)) && (!gen || x.genero === gen) && (!ext || x[def.extra.campo] === ext) &&
    (!f.saga || sagaDe(x) === f.saga) && (!f.autor || autoresDe(x).includes(f.autor)) && (!f.epoca || epocaDe(x) === f.epoca));
  estado.visibles = items.length;
  actualizarCuentaFiltros();

  const clave = { titulo: (x) => x.titulo, autor: def.autor, anio: (x) => x.anio, anadido: (x) => x.anadido }[orden];
  items.sort((a, b) => String(clave(a) || "").localeCompare(String(clave(b) || ""), "es", { numeric: true }));
  if (orden === "anadido") items.reverse();

  pintarEspacios();
  // en la cuadrícula, sin un espacio elegido, se agrupan por espacio de la casa
  const agrupar = estado.vista === "grid" && !estado.espacio && espaciosUsados().length > 1;
  if (agrupar) {
    const ordenEsp = espaciosUsados().map(([e]) => e);
    items.sort((a, b) => ordenEsp.indexOf(espacioDe(a)) - ordenEsp.indexOf(espacioDe(b)));
  }
  const lista = $("#lista");
  // si solo se repinta lo mismo (p. ej. al guardar en segundo plano), la estantería no se mueve de sitio
  const firma = estado.vista + estado.col + items.map((x) => x.id).join();
  const sitio = lista.dataset.firma === firma ? lista.scrollLeft : 0;
  lista.dataset.firma = firma;
  lista.className = (estado.vista === "estante" ? "estante " : estado.vista === "anillo" ? "anillo " : "grid ") + estado.col;
  lista.innerHTML = "";
  if (estado.vista === "anillo") { pintarAnillo(items, def); $("#vacio").hidden = items.length > 0;
    for (const c of Object.keys(COLECCIONES)) $("#n-" + c).textContent = enModo(c).length; ajustarTamano(); pintarBotonVista(); return; }
  let grupoActual = null;
  for (const x of items) {
    if (agrupar && espacioDe(x) !== grupoActual) {
      grupoActual = espacioDe(x);
      const n = items.filter((y) => espacioDe(y) === grupoActual).length;
      lista.insertAdjacentHTML("beforeend", `<h2 class="titulo-espacio" aria-label="${esc(grupoActual)}, ${n}" title="${esc(grupoActual)}">${iconoEspacio(grupoActual)}${inicialEspacio(grupoActual)}<small>${n}</small></h2>`);
    }
    const b = document.createElement("button");
    b.className = "item";
    const img = portadaHTML(x);
    b.innerHTML = estado.vista === "estante"
      ? `<span class="libro"><span class="lomo"><b>${esc(x.titulo)}</b> ${esc(def.autor(x) || "")}</span>${img}</span>`
      : `<div class="marco">${img}</div>`; // solo la portada: los datos se ven al abrirla
    b.setAttribute("aria-label", [x.titulo, def.autor(x)].filter(Boolean).join(", "));
    b.onclick = () => abrirFicha(x);
    lista.append(b);
  }
  if (estado.vista === "estante") {
    lista.insertAdjacentHTML("beforeend", '<div class="leyenda" aria-hidden="true"><b></b><span></span></div>');
    leyendaDe = null;
    leyendas = items.map((x) => [x.titulo, def.autor(x) || ""]);
    lista.scrollLeft = sitio;
    girarEstante(); // colocada antes de verse, sin parpadeo
  }
  ajustarTamano();
  pintarBotonVista();
  $("#vacio").hidden = items.length > 0;
  for (const c of Object.keys(COLECCIONES)) $("#n-" + c).textContent = enModo(c).length;
}

// ---------- Lista de deseos: lo que quiero comprar, separado de lo que ya tengo ----------
estado.deseos = false;
const enModo = (col) => estado.datos[col].filter((x) => !!x.deseo === estado.deseos);
$("#btn-deseos").onclick = () => {
  estado.deseos = !estado.deseos;
  estado.espacio = "";
  document.body.classList.toggle("modo-deseos", estado.deseos);
  $("#btn-deseos").setAttribute("aria-pressed", estado.deseos);
  $("h1").textContent = estado.deseos ? "Lista de deseos" : "Acervo";
  prepararFiltros();
  if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) document.startViewTransition(pintar);
  else pintar();
};

// ---------- Espacios de la casa: salón, mi habitación… ----------
estado.espacio = "";
const SIN_ESPACIO = "Sin espacio asignado";
const espacioDe = (x) => (x.ubicacion || "").trim() || SIN_ESPACIO;
function espaciosUsados() {
  const c = new Map();
  for (const x of enModo(estado.col)) c.set(espacioDe(x), (c.get(espacioDe(x)) || 0) + 1);
  // los que tienen nombre primero (más llenos antes); «sin espacio» al final
  return [...c].sort((a, b) => (a[0] === SIN_ESPACIO) - (b[0] === SIN_ESPACIO) || b[1] - a[1] || a[0].localeCompare(b[0], "es"));
}
// Cada espacio tiene su icono según el nombre; el nombre no se escribe
const DIBUJOS_ESPACIO = {
  casa: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
  cama: '<path d="M3 5v14M3 16h18M21 19v-5a3 3 0 0 0-3-3H3"/><path d="M6 11V9.5A1.5 1.5 0 0 1 7.500 8h2A1.5 1.500 0 0 1 11 9.500V11"/>',
  sofa: '<path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3"/><path d="M3 12.500a2 2 0 0 1 4 0V14h10v-1.500a2 2 0 0 1 4 0V18H3z"/><path d="M5.500 18v2M18.500 18v2"/>',
  mesa: '<path d="M3 9h18M5 9v11M19 9v11M13 9v5h6"/><path d="M8 9V5h4"/>',
  cocina: '<path d="M5 10h14v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM2.500 12H5M19 12h2.500M9 7V4M12 7V4M15 7V4"/>',
  puerta: '<path d="M6 20V4h12v16M3 20h18M14.500 12v.500"/>',
  caja: '<path d="M4 8h16v12H4zM3 4h18v4H3zM10 12h4"/>',
  ebook: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M8.5 7h7M8.5 10.5h7M8.5 14h4M11 18.500h2"/>',
  interrogacion: '<circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/><path d="M9.800 9.500a2.300 2.300 0 1 1 3.300 2.100c-.700.400-1.100.900-1.100 1.700M12 16.500v.100"/>',
  sitio: '<path d="M12 21s-7-6-7-11.500a7 7 0 0 1 14 0C19 15 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
};
function tipoEspacio(nombre) {
  if (!nombre) return "casa";
  if (nombre === SIN_ESPACIO) return "interrogacion";
  const t = normal(nombre);
  if (/e-?book|kindle|kobo|digital|electronico|tablet|ipad/.test(t)) return "ebook";
  if (/salon|sala|sofa|comedor/.test(t)) return "sofa";
  if (/habitacion|dormitorio|cuarto|cama|carlos/.test(t)) return "cama";
  if (/despacho|estudio|oficina|escritorio/.test(t)) return "mesa";
  if (/cocina/.test(t)) return "cocina";
  if (/pasillo|entrada|recibidor/.test(t)) return "puerta";
  if (/trastero|garaje|caja|altillo/.test(t)) return "caja";
  return "sitio";
}
const iconoEspacio = (nombre) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${DIBUJOS_ESPACIO[tipoEspacio(nombre)]}</svg>`;
// Solo si dos espacios comparten dibujo se añade su inicial, para poder distinguirlos
function inicialEspacio(nombre) {
  const iguales = espaciosUsados().filter(([e]) => tipoEspacio(e) === tipoEspacio(nombre));
  return nombre && iguales.length > 1 ? `<span>${esc(nombre.trim()[0].toUpperCase())}</span>` : "";
}
function pintarEspacios() {
  const usados = espaciosUsados();
  const caja = $("#espacios");
  const conNombre = usados.filter(([e]) => e !== SIN_ESPACIO);
  caja.hidden = estado.deseos || !conNombre.length;
  if (caja.hidden) return;
  const total = usados.reduce((t, [, n]) => t + n, 0);
  const lista = [["", "Toda la casa", total], ...usados.map(([e, n]) => [e, e, n])];
  caja.innerHTML = lista.map(([v, t, n]) => {
    return `<button type="button" class="espacio${estado.espacio === v ? " activo" : ""}" data-espacio="${esc(v)}" aria-pressed="${estado.espacio === v}" aria-label="${esc(t)}, ${n}" title="${esc(t)}">${iconoEspacio(v)}${inicialEspacio(v)}<small>${n}</small></button>`;
  }).join("");
}
$("#espacios").addEventListener("click", (e) => {
  const b = e.target.closest(".espacio"); if (!b) return;
  estado.espacio = b.dataset.espacio;
  pintar();
});
// El espacio se elige de un desplegable con los que ya existen; «Nuevo espacio…» deja escribir uno
function espaciosGuardados() {
  const tienen = Object.values(estado.datos).flat().map((x) => (x.ubicacion || "").trim()).filter(Boolean);
  const cuenta = {}; tienen.forEach((e) => (cuenta[e] = (cuenta[e] || 0) + 1));
  return Object.keys(cuenta).sort((a, b) => cuenta[b] - cuenta[a] || a.localeCompare(b, "es"));
}
function ponerDesplegableEspacios(actual, editor) {
  const viejo = $('#campos [name="ubicacion"]');
  if (!viejo) return;
  const lista = espaciosGuardados();
  if (actual && !lista.includes(actual)) lista.unshift(actual);
  const ideas = lista.length ? [] : ["Salón", "Mi habitación", "Despacho"];
  const caja = document.createElement("div");
  caja.className = "elegir-espacio";
  caja.innerHTML = `<select name="ubicacion" ${editor ? "" : "disabled"}>
      <option value="">Sin espacio</option>
      ${[...lista, ...ideas].map((e) => `<option ${e === actual ? "selected" : ""}>${esc(e)}</option>`).join("")}
      <option value="__nuevo">Nuevo espacio…</option>
    </select>
    <input name="ubicacion-nuevo" placeholder="Nombre del espacio, p. ej. Pasillo" hidden autocomplete="off">`;
  viejo.replaceWith(caja);
  const sel = caja.querySelector("select"), nuevo = caja.querySelector("input");
  sel.onchange = () => {
    nuevo.hidden = sel.value !== "__nuevo";
    if (!nuevo.hidden) nuevo.focus(); // aquí sí: el usuario ha pedido escribir
  };
}
// valor final del espacio, venga del desplegable o del campo «nuevo»
function espacioElegido() {
  const sel = $('#campos [name="ubicacion"]');
  if (!sel) return "";
  return sel.value === "__nuevo" ? ($('#campos [name="ubicacion-nuevo"]').value || "").trim() : sel.value;
}
function rellenarListaEspacios() {
  const tienen = [...new Set(Object.values(estado.datos).flat().map((x) => (x.ubicacion || "").trim()).filter(Boolean))];
  const ideas = ["Salón", "Mi habitación", "Despacho", "Pasillo", "Cuarto de invitados", "Trastero"];
  $("#lista-espacios").innerHTML = [...new Set([...tienen, ...ideas])].map((e) => `<option value="${esc(e)}">`).join("");
}

// ---------- Filtro inteligente: sagas, autores y épocas salen solos de tu colección ----------
estado.filtros = { saga: "", autor: "", epoca: "" };
// «Heartstopper 4. Más que palabras» → «Heartstopper»; «Harry Potter y…» no (sin número)
// Sagas conocidas cuyos títulos no llevan número
const SAGAS = {
  "Los juegos del hambre": ["los juegos del hambre", "en llamas", "sinsajo", "balada de pajaros cantores y serpientes", "amanecer en la cosecha", "amanecer de la cosecha"],
  "La quinta ola": ["la quinta ola", "el mar infinito", "la ultima estrella"],
  "Las crónicas de Narnia": ["el sobrino del mago", "el leon, la bruja y el armario", "el leon la bruja y el armario", "el caballo y el muchacho", "el principe caspian", "la travesia del viajero del alba", "la silla de plata", "la ultima batalla"],
  "Harry Potter": ["harry potter"],
  "Crepúsculo": ["crepusculo", "luna nueva", "eclipse", "amanecer", "sol de medianoche"],
  "Divergente": ["divergente", "insurgente", "leal"],
  "El señor de los anillos": ["la comunidad del anillo", "las dos torres", "el retorno del rey", "el señor de los anillos"],
  "Canción de hielo y fuego": ["juego de tronos", "choque de reyes", "tormenta de espadas", "festin de cuervos", "danza de dragones"],
  "Percy Jackson": ["percy jackson"],
  "El cementerio de los libros olvidados": ["la sombra del viento", "el juego del angel", "el prisionero del cielo", "el laberinto de los espiritus"],
  "Millennium": ["los hombres que no amaban a las mujeres", "la chica que soñaba con una cerilla", "la reina en el palacio de las corrientes de aire"],
  "Cazadores de sombras": ["cazadores de sombras"],
  "Heartstopper": ["heartstopper"],
};
const normal = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
function sagaDe(x) {
  if (x.saga) return x.saga.trim();
  const t = normal(x.titulo);
  for (const [saga, titulos] of Object.entries(SAGAS)) if (titulos.some((k) => t === k || t.startsWith(k + " ") || t.startsWith(k + ":") || t.startsWith(k + "."))) return saga;
  const m = String(x.titulo || "").match(/^(.{3,}?)\s*(?:[,:#(-]\s*)?(?:vol(?:umen)?\.?\s*|libro\s*|tomo\s*|n[ºo°]\.?\s*)?(\d{1,2}|[IVX]{1,4})\s*(?:[.:)\-–]|$)/i);
  return m ? m[1].replace(/[\s,:#(-]+$/, "").trim() : "";
}
const autoresDe = (x) => String(COLECCIONES[estado.col].autor(x) || "").split(/\s*(?:,|;)\s*/).map((a) => a.trim()).filter((a) => a.length > 1);
const ROMANOS = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI"];
function epocaDe(x) {
  const a = parseInt(x.anio, 10);
  if (!a || a < 1000 || a > 2100) return "";
  if (estado.col === "discos") return a >= 2000 ? `Años ${a - (a % 10)}` : `Años ${String(a - (a % 10)).slice(2)}`;
  return "Siglo " + ROMANOS[Math.floor((a - 1) / 100) + 1];
}
function contar(lista, fn, minimo = 1) {
  const c = new Map();
  for (const x of lista) for (const v of [].concat(fn(x)).filter(Boolean)) c.set(v, (c.get(v) || 0) + 1);
  return [...c].filter(([, n]) => n >= minimo);
}
// Cada filtro es una línea con su selector; las que no tienen nada que elegir no salen
function pintarGruposFiltro() {
  const datos = enModo(estado.col), esLibro = estado.col === "libros";
  const abc = (a, b) => a[0].localeCompare(b[0], "es");
  const listas = {
    saga: [esLibro ? "Saga" : "Serie", contar(datos, sagaDe, 2).sort(abc)],
    autor: [esLibro ? "Autor" : "Artista", contar(datos, autoresDe).sort(abc)],
    epoca: [esLibro ? "Época" : "Década", contar(datos, epocaDe).sort((a, b) => b[0].localeCompare(a[0], "es", { numeric: true }))],
  };
  for (const [clave, [titulo, valores]] of Object.entries(listas)) {
    const sel = $("#filtro-" + clave);
    sel.previousElementSibling.textContent = titulo;
    sel.innerHTML = `<option value="">${clave === "saga" || clave === "epoca" ? "Todas" : "Todos"}</option>` + valores.map(([v]) => `<option>${esc(v)}</option>`).join("");
    sel.value = estado.filtros[clave];
    sel.parentElement.hidden = !valores.length;
  }
  $("#filtro-genero").parentElement.hidden = $("#filtro-genero").options.length < 2;
  actualizarCuentaFiltros();
}
function actualizarCuentaFiltros() {
  const n = Object.values(estado.filtros).filter(Boolean).length + [$("#filtro-genero").value, $("#filtro-extra").value].filter(Boolean).length;
  const c = $(".cuenta-filtros");
  c.hidden = !n; c.textContent = n;
  $("#btn-filtros").classList.toggle("con-filtros", n > 0);
  $("#btn-quitar-filtros").hidden = !n;
  document.querySelectorAll(".linea-filtro select").forEach((x) => x.classList.toggle("elegido", x.id !== "orden" && !!x.value));
  const t = estado.visibles;
  $("#btn-ver-filtros").textContent = t ? `Ver ${t} ${estado.col === "libros" ? (t === 1 ? "libro" : "libros") : (t === 1 ? "disco" : "discos")}` : "No hay ninguno";
}
$("#btn-filtros").onclick = () => { pintarGruposFiltro(); $("#dlg-filtros").showModal(); };
for (const clave of ["saga", "autor", "epoca"]) {
  $("#filtro-" + clave).addEventListener("input", (e) => { estado.filtros[clave] = e.target.value; pintar(); });
}
$("#btn-quitar-filtros").onclick = () => {
  estado.filtros = { saga: "", autor: "", epoca: "" };
  $("#filtro-genero").value = ""; $("#filtro-extra").value = "";
  pintar(); pintarGruposFiltro();
  $("#t-filtros").focus();
};
$("#dlg-filtros").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

function prepararFiltros() {
  const def = COLECCIONES[estado.col];
  const generos = [...new Set(estado.datos[estado.col].map((x) => x.genero).filter(Boolean))].sort();
  estado.filtros = { saga: "", autor: "", epoca: "" };
  $("#lbl-extra").firstElementChild.textContent = estado.col === "libros" ? "Estado" : "Formato";
  $("#filtro-genero").innerHTML = `<option value="">Todos</option>` +
    generos.map((g) => `<option>${esc(g)}</option>`).join("");
  $("#filtro-extra").innerHTML = `<option value="">Todos</option>` +
    def.extra.opciones.map((o) => `<option>${o}</option>`).join("");
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// ---------- Ficha (añadir / editar) ----------
function abrirFicha(item) {
  const def = COLECCIONES[estado.col];
  estado.editando = item || null;
  estado.colFicha = estado.col;
  $("#ficha-titulo").textContent = item ? "Editar " + def.nombre : "Añadir " + def.nombre;
  $("#lbl-codigo").textContent = def.etiquetaCodigo;
  $("#codigo").value = "";
  $("#codigo").inputMode = "text";
  $("#estado-busqueda").textContent = "";
  $("#resultados").innerHTML = "";
  const editor = !!cfg.token;
  $("#btn-borrar").hidden = !item || !editor;
  $(".buscador").hidden = !!item || !editor;
  if (item && !editor) $("#ficha-titulo").textContent = item.titulo;

  $("#campos").innerHTML = def.campos.map(([k, etq, cls = "", tipo]) => {
    const v = esc(item?.[k] ?? (k === "estado" ? "Pendiente" : k === "formato" ? "Vinilo" : ""));
    let control;
    if (Array.isArray(tipo)) control = `<select name="${k}">${tipo.map((o) => `<option ${o === (item?.[k] ?? v) ? "selected" : ""}>${o}</option>`).join("")}</select>`;
    else if (tipo === "textarea") control = `<textarea name="${k}" rows="2">${v}</textarea>`;
    else control = `<input name="${k}" value="${v}">`;
    if (tipo === "estrellas") return campoEstrellas(k, etq, item?.[k]);
    if (cls === "oculto") return `<input type="hidden" name="${k}" value="${v}">`;
    return `<label class="${cls}">${etq}${control}</label>`;
  }).join("");
  $("#campos").querySelectorAll("input,select,textarea").forEach((el) => (el.disabled = !editor));
  ponerDesplegableEspacios(item?.ubicacion || "", editor);
  const esDeseo = item ? !!item.deseo : estado.deseos;
  if (esDeseo) $("#ficha-titulo").textContent = item ? (editor ? "Editar deseo" : item.titulo) : "Añadir a la lista de deseos";
  $("#btn-ya-lo-tengo").hidden = !(item && item.deseo && editor);
  estado.portadaNueva = null;
  $("#dlg-ficha").classList.toggle("discos-ficha", estado.col === "discos");
  $("#btn-portada").hidden = !editor;
  $("#nota-portada").hidden = !editor;
  pintarPortada();
  modoLectura(!!item);
  $("#dlg-ficha").showModal();
  // que no salte el teclado: el foco va al título, no a la casilla de escribir
  if (document.activeElement?.matches("input, textarea")) document.activeElement.blur();
  $("#ficha-titulo").focus({ preventScroll: true });
  mostrarInfoExtra(item);
}

// ---------- Puntuación de 1 a 5 estrellas (vacía = sin puntuar) ----------
const ESTRELLA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.700 5.700 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.800z"/></svg>';
const aNota = (v) => entre(Math.round(+v || 0), 0, 5);
const textoNota = (n) => (n ? `${n} de 5 estrellas` : "Sin puntuar");
function estrellas(v) {
  const n = aNota(v);
  return `<p class="estrellas" role="img" aria-label="${textoNota(n)}">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "llena" : ""}">${ESTRELLA}</i>`).join("")}</p>`;
}
function campoEstrellas(k, etq, v) {
  const n = aNota(v);
  return `<div class="ancho campo-estrellas" role="group" aria-label="${etq}"><span>${etq}</span><input type="hidden" name="${k}" value="${n || ""}">
    <div class="estrellas">${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-n="${i}" class="${i <= n ? "llena" : ""}" aria-pressed="${i === n}" aria-label="${i} ${i === 1 ? "estrella" : "estrellas"}">${ESTRELLA}</button>`).join("")}</div></div>`;
}
$("#campos").addEventListener("click", (e) => {
  const b = e.target.closest(".campo-estrellas button"); if (!b) return;
  const campo = b.closest(".campo-estrellas").querySelector("input");
  const n = +b.dataset.n === +campo.value ? 0 : +b.dataset.n; // tocar la misma otra vez la quita
  campo.value = n || "";
  b.parentElement.querySelectorAll("button").forEach((x) => {
    x.classList.toggle("llena", +x.dataset.n <= n);
    x.setAttribute("aria-pressed", +x.dataset.n === n);
  });
});

// ---------- Vista de lectura: al abrir un elemento se ve, no se edita (el lápiz pasa a editar) ----------
function modoLectura(si) {
  const dlg = $("#dlg-ficha"), x = estado.editando, col = estado.colFicha || estado.col, def = COLECCIONES[col];
  dlg.classList.toggle("modo-lectura", si);
  $("#lectura").hidden = !si;
  $("#btn-editar").hidden = !si || !cfg.token;
  $("#btn-compartir").hidden = !si || !x;
  if (!si || !x) {
    if (x) $("#ficha-titulo").textContent = "Editar " + def.nombre;
    return;
  }
  $("#ficha-titulo").textContent = x.deseo ? "En tu lista de deseos" : (col === "libros" ? "Libro" : "Disco");
  const datos = col === "libros"
    ? [x.editorial, x.anio, x.paginas && x.paginas + " páginas"]
    : [x.sello, x.anio, x.formato];
  const lugar = [x.ubicacion && `En ${x.ubicacion}`, sagaDe(x) && `Saga: ${sagaDe(x)}`, col === "libros" && x.estado].filter(Boolean);
  $("#lectura").innerHTML = `
    <div class="lectura-portada">${portadaHTML(x)}</div>
    <h3 class="lectura-titulo">${esc(x.titulo)}</h3>
    <p class="lectura-autor">${esc(def.autor(x) || "")}</p>
    ${estrellas(x.puntuacion)}
    <p class="lectura-datos">${datos.filter(Boolean).map(esc).join(", ")}</p>
    ${lugar.length ? `<p class="lectura-chips">${lugar.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : ""}
    ${x.notas ? `<p class="lectura-notas">${esc(x.notas)}</p>` : ""}`;
}
$("#btn-editar").onclick = () => { modoLectura(false); $("#dlg-ficha").scrollTop = 0; };
$("#btn-cerrar-ficha").onclick = () => { detenerCamara(); $("#dlg-ficha").close(); };

// ---------- Compartir: imagen vertical (1080×1920) para stories ----------
const story = { archivo: null, turno: 0, url: "" };
function cargarImagen(src) {
  return new Promise((ok) => {
    if (!src) return ok(null);
    const i = new Image();
    i.crossOrigin = "anonymous"; // sin este permiso la imagen no se podría exportar
    i.onload = () => ok(i.naturalWidth > 40 ? i : null);
    i.onerror = () => ok(null);
    setTimeout(() => ok(null), 8000);
    i.src = src;
  });
}
async function portadaStory(x) {
  const p = x.portada || "";
  return await cargarImagen(portadaGrande(p))
    || (p.startsWith("portadas/") && cfg.repo ? await cargarImagen(`https://raw.githubusercontent.com/${cfg.repo}/HEAD/${p}`) : null);
}
// Parte un texto en líneas que quepan; si sobran, la última acaba en puntos suspensivos
function lineasDe(g, texto, ancho, max) {
  const lineas = []; let l = "";
  for (const pal of String(texto).split(/\s+/).filter(Boolean)) {
    if (l && g.measureText(l + " " + pal).width > ancho) { lineas.push(l); l = pal; } else l = l ? l + " " + pal : pal;
  }
  if (l) lineas.push(l);
  const sobran = lineas.length > max, r = lineas.slice(0, max);
  return r.map((t, i) => {
    let u = t, corta = sobran && i === max - 1;
    while (u.length > 1 && g.measureText(u + (corta ? "…" : "")).width > ancho) { u = u.slice(0, -1); corta = true; }
    return corta ? u.trimEnd() + "…" : u;
  });
}
async function crearStory(x, col, frase = "") {
  const W = 1080, H = 1920, disco = col === "discos", letra = '"Inter", -apple-system, "Segoe UI", sans-serif';
  const [img] = await Promise.all([portadaStory(x),
    Promise.race([Promise.all(["600 64px Inter", "400 40px Inter"].map((f) => document.fonts.load(f, "Añ"))).catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))])]);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.imageSmoothingQuality = "high"; g.textAlign = "center"; g.textBaseline = "alphabetic";
  const autor = COLECCIONES[col].autor(x) || "", nota = aNota(x.puntuacion);
  // medidas de cada pieza, para centrar el conjunto entre las zonas que tapa Instagram (250 px arriba y abajo)
  const razon = img ? img.naturalWidth / img.naturalHeight : disco ? 1 : 2 / 3;
  let ph = disco ? 780 : 900, pw = ph * razon;
  if (pw > 780) { pw = 780; ph = pw / razon; }
  g.font = `600 64px ${letra}`; const titulo = lineasDe(g, x.titulo || "", 880, 2);
  g.font = `400 40px ${letra}`; const quien = lineasDe(g, autor, 880, 1);
  g.font = `400 38px ${letra}`; let dicho = frase ? lineasDe(g, `«${frase}»`, 820, 4) : [];
  // líneas parejas: estrecha el texto mientras no haga falta otra línea ni se corte
  if (dicho.length > 1 && !dicho.at(-1).endsWith("…")) for (let a = 800; a > 400; a -= 20) {
    const r = lineasDe(g, `«${frase}»`, a, 5);
    if (r.length > dicho.length || r.some((t) => t.endsWith("…"))) break;
    dicho = r;
  }
  if (dicho.length && !dicho.at(-1).endsWith("»")) dicho.push(dicho.pop() + "»");
  const resto = 100 + titulo.length * 76 + (quien.length ? 62 : 0) + (nota ? 118 : 0) + (dicho.length ? 40 + dicho.length * 54 : 0);
  if (dicho.length && ph + resto > 1320) { ph = 1320 - resto; pw = ph * razon; } // con frase, la portada cede sitio
  const alto = ph + resto;
  let y = dicho.length ? 230 + (1330 - alto) / 2 : 230 + (1390 - alto) / 2;
  const px = (W - pw) / 2;
  // tres sombras, como en la estantería: contacto, cuerpo y una amplia debajo que la despega del fondo
  for (const [color, difusa, baja, mete] of [["rgba(0,0,0,.30)", 14, 6, 2], ["rgba(0,0,0,.34)", 60, 36, 16], ["rgba(0,0,0,.46)", 90, 84, 52]]) {
    g.save();
    g.shadowColor = color; g.shadowBlur = difusa; g.shadowOffsetY = baja;
    g.fillStyle = "#fff"; g.fillRect(px + mete, y + mete, pw - mete * 2, ph - mete * 2);
    g.restore();
  }
  g.save();
  g.beginPath(); g.roundRect ? g.roundRect(px, y, pw, ph, 10) : g.rect(px, y, pw, ph); g.clip();
  if (img) g.drawImage(img, px, y, pw, ph);
  else {
    const [, fondo, tinta] = portadaGenerada(x).match(/background:([^;]+);color:([^"]+)/);
    g.fillStyle = fondo; g.fillRect(px, y, pw, ph);
    g.fillStyle = tinta; g.font = "400 68px Georgia, serif";
    lineasDe(g, x.titulo || "", pw - 110, 6).forEach((t, i) => g.fillText(t, W / 2, y + 170 + i * 80));
  }
  g.restore();
  y += ph + 100;
  g.fillStyle = "#141414"; g.font = `600 64px ${letra}`;
  titulo.forEach((t) => { y += 76; g.fillText(t, W / 2, y - 20); });
  if (quien.length) { y += 62; g.fillStyle = "#6f6f6b"; g.font = `400 40px ${letra}`; g.fillText(quien[0], W / 2, y - 16); }
  if (nota) {
    const forma = new Path2D(ESTRELLA.match(/ d="([^"]+)"/)[1]), k = 3, paso = 88;
    g.lineWidth = 1.5; g.lineJoin = "round";
    for (let i = 0; i < 5; i++) {
      g.save(); g.translate(W / 2 + (i - 2) * paso - 12 * k, y + 38); g.scale(k, k);
      g.fillStyle = g.strokeStyle = i < nota ? "#141414" : "#dededa"; g.fill(forma); g.stroke(forma); g.restore();
    }
    y += 118;
  }
  if (dicho.length) {
    y += 40; g.fillStyle = "#141414"; g.font = `400 38px ${letra}`;
    dicho.forEach((t) => { y += 54; g.fillText(t, W / 2, y - 14); });
  }
  g.fillStyle = "#141414"; g.font = `600 36px ${letra}`; g.fillText("Acervo", W / 2, 1660);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.93));
  const nombre = (x.titulo || "acervo").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
  return new File([blob], `acervo-${nombre || "story"}.jpg`, { type: "image/jpeg" });
}
const puedeCompartir = (f) => { try { return !!navigator.canShare?.({ files: [f] }); } catch { return false; } };
// La frase se recuerda solo en este aparato: no se guarda en la biblioteca, que es pública
const leerFrases = () => { try { return JSON.parse(localStorage.getItem("bib-frases")) || {}; } catch { return {}; } };
$("#btn-compartir").onclick = () => {
  story.x = estado.editando; story.col = estado.colFicha || estado.col;
  $("#img-story").hidden = true;
  $("#btn-enviar-story").textContent = "Compartir";
  $("#frase-story").value = leerFrases()[story.x.id] || "";
  $("#dlg-compartir").showModal();
  prepararStory();
};
$("#frase-story").oninput = () => {
  const f = leerFrases(), v = $("#frase-story").value.trim();
  if (v) f[story.x.id] = v; else delete f[story.x.id];
  localStorage.setItem("bib-frases", JSON.stringify(f));
  story.turno++; story.archivo = null; $("#btn-enviar-story").disabled = true;
  clearTimeout(story.reloj); story.reloj = setTimeout(prepararStory, 200);
};
$("#frase-story").onkeydown = (e) => { if (e.key === "Enter") e.target.blur(); };
async function prepararStory() {
  const { x, col } = story, turno = ++story.turno;
  const img = $("#img-story"), b = $("#btn-enviar-story");
  story.archivo = null; b.disabled = true;
  // la imagen se prepara antes: el iPhone solo deja compartir justo al tocar el botón
  try {
    const f = await crearStory(x, col, $("#frase-story").value.trim());
    if (turno !== story.turno) return;
    URL.revokeObjectURL(story.url);
    story.archivo = f; story.url = URL.createObjectURL(f);
    img.src = story.url; img.alt = `Imagen para compartir ${x.titulo}`; img.hidden = false;
    b.textContent = puedeCompartir(f) ? "Compartir" : "Descargar imagen"; b.disabled = false;
  } catch { if (turno === story.turno) { $("#dlg-compartir").close(); avisar("No se ha podido crear la imagen. Prueba otra vez."); } }
}
$("#btn-enviar-story").onclick = async () => {
  const f = story.archivo; if (!f) return;
  if (puedeCompartir(f)) {
    try { await navigator.share({ files: [f] }); return; }
    catch (e) { if (e.name === "AbortError") return; } // ha cerrado el menú
  }
  const a = document.createElement("a"); a.href = story.url; a.download = f.name; a.click();
};
$("#btn-cerrar-compartir").onclick = () => $("#dlg-compartir").close();
$("#dlg-compartir").addEventListener("close", () => { story.turno++; clearTimeout(story.reloj); });

// ---------- Más información al abrir un libro (resumen) o un disco (canciones y créditos) ----------
const cacheInfo = new Map();
async function mostrarInfoExtra(item) {
  const caja = $("#info-extra");
  caja.hidden = !item;
  caja.innerHTML = "";
  if (!item) return;
  const col = estado.col;
  // ya guardado con el disco/libro: sale al instante, sin buscar nada
  if (item.info) { caja.innerHTML = item.info + botonActualizarInfo(); return; }
  caja.innerHTML = `<p class="ayuda cargando">${col === "libros" ? "Buscando el resumen…" : "Buscando canciones y créditos…"}</p>`;
  const html = await buscarInfo(item, col);
  if (estado.editando !== item) return; // ya se abrió otra ficha
  caja.innerHTML = html ? html + botonActualizarInfo()
    : `<p class="ayuda">${col === "libros" ? "No he encontrado un resumen de este libro." : "No he encontrado los créditos de este disco."}</p>`;
}
const botonActualizarInfo = () => cfg.token ? `<p><button type="button" class="enlace" id="btn-actualizar-info">Volver a buscar esta información</button></p>` : "";
document.addEventListener("click", async (e) => {
  if (e.target.id !== "btn-actualizar-info") return;
  const x = estado.editando; if (!x) return;
  delete x.info; delete vivo(estado.col, x)?.info; cacheInfo.delete(estado.col + ":" + x.id);
  mostrarInfoExtra(x);
});

// Busca la información una vez y, si encuentra algo, la guarda con el elemento para siempre
async function buscarInfo(item, col) {
  const clave = col + ":" + item.id;
  if (!cacheInfo.has(clave)) cacheInfo.set(clave, (col === "libros" ? infoLibro(item) : infoDisco(item)).catch(() => ""));
  const html = await cacheInfo.get(clave);
  const v = vivo(col, item);
  if (html && cfg.token && v && !v.info) {
    v.info = item.info = html;
    persistir(`Guardar ${col === "libros" ? "resumen" : "canciones y créditos"}: ${item.titulo}`, col, true);
  }
  return html;
}

const textoPlano = (h) => { const d = document.createElement("div"); d.innerHTML = String(h || "").replace(/<br\s*\/?>|<\/p>/gi, "\n"); return d.textContent.trim(); };
const parrafos = (t) => t.split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");

async function infoLibro(x) {
  const isbn = String(x.isbn || "").replace(/[^0-9X]/gi, "");
  let resumen = "", temas = [];
  if (isbn) {
    try {
      const r = await (await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`)).json();
      const v = r.items?.[0]?.volumeInfo;
      if (v) { resumen = textoPlano(v.description); temas = v.categories || []; }
    } catch {}
    if (!resumen) try {
      const ed = await (await fetch(`https://openlibrary.org/isbn/${isbn}.json`)).json();
      const obra = ed.works?.[0]?.key;
      if (obra) {
        const w = await (await fetch(`https://openlibrary.org${obra}.json`)).json();
        resumen = textoPlano(typeof w.description === "string" ? w.description : w.description?.value);
        if (!temas.length) temas = (w.subjects || []).slice(0, 5);
      }
    } catch {}
  }
  if (!resumen && x.titulo) try {
    const q = `intitle:${x.titulo}` + (x.autor ? ` inauthor:${x.autor.split(",")[0]}` : "");
    const r = await (await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5`)).json();
    const v = (r.items || []).map((i) => i.volumeInfo).find((v) => v.description);
    if (v) { resumen = textoPlano(v.description); temas = v.categories || []; }
  } catch {}
  let fuente = "";
  if (!resumen && x.titulo) try {
    // último recurso: Wikipedia en español, solo si el artículo menciona al autor
    const q = encodeURIComponent(`${x.titulo} ${x.autor ? x.autor.split(",")[0] : ""} libro`);
    const r = await (await fetch(`https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&srlimit=3&format=json&origin=*`)).json();
    for (const h of r.query?.search || []) {
      const res = await (await fetch(`https://es.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(h.title)}`)).json();
      const ape = (x.autor || "").split(",")[0].trim().split(" ").pop()?.toLowerCase();
      if (res.extract && res.type !== "disambiguation" && (!ape || res.extract.toLowerCase().includes(ape))) {
        resumen = res.extract; fuente = res.content_urls?.desktop?.page || ""; break;
      }
    }
  } catch {}
  if (!resumen) return "";
  return `<h3>Argumento</h3>${fuente ? `<p class="ayuda"><a href="${esc(fuente)}" target="_blank" rel="noopener">De Wikipedia</a></p>` : ""}<div class="resumen">${parrafos(resumen)}</div>` +
    (temas.length ? `<p class="temas">${temas.map((t) => `<span>${esc(t)}</span>`).join("")}</p>` : "");
}

async function mbJSON(url) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(url).catch(() => null);
    if (r?.ok) return r.json();
    await new Promise((ok) => setTimeout(ok, 1000 + i * 800));
  }
  throw new Error("ocupado");
}

const ROLES = {
  producer: "Producción", "co-producer": "Coproducción", engineer: "Ingeniería de sonido", "recording": "Grabación",
  "audio": "Sonido", mix: "Mezcla", mastering: "Masterización", composer: "Música", lyricist: "Letra", writer: "Composición",
  arranger: "Arreglos", orchestrator: "Orquestación", conductor: "Dirección", "vocal": "Voz", "instrument": "Músicos",
  performer: "Intérpretes", "design/illustration": "Diseño", design: "Diseño", photography: "Fotografía", "art direction": "Dirección de arte",
  illustration: "Ilustración", "graphic design": "Diseño gráfico", programming: "Programación", misc: "Otros",
};

async function infoDisco(x) {
  let id = x.mbid;
  if (!id) {
    const cod = String(x.codigo || "").replace(/\D/g, "");
    const q = cod.length >= 8
      ? variantesCodigo(cod).map((v) => `barcode:${v}`).join(" OR ")
      : `release:"${x.titulo}"` + (x.artista ? ` AND artist:"${x.artista}"` : "");
    const r = await mbJSON(`https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(q)}&fmt=json&limit=5`);
    const rel = (r.releases || []).find((v) => cod.length < 8 || sinCeros(v.barcode) === sinCeros(cod)) || (cod.length < 8 ? null : (r.releases || [])[0]);
    id = rel?.id;
  }
  if (!id) return "";
  const inc = "recordings+artist-credits+labels+artist-rels+recording-level-rels+work-rels+work-level-rels";
  const d = await mbJSON(`https://musicbrainz.org/ws/2/release/${id}?inc=${inc}&fmt=json`);

  // créditos: del disco, de cada grabación y de cada obra (compositores y letristas)
  const creditos = new Map(), musicos = new Map();
  const anota = (rels = []) => rels.filter((r) => r.artist).forEach((r) => {
    if (r.type === "instrument" || r.type === "vocal") {
      // músicos agrupados por persona: «Aaron Dessner (piano, guitarra)»
      const que = r.attributes?.length ? r.attributes : [r.type === "vocal" ? "voz" : "instrumentos"];
      if (!musicos.has(r.artist.name)) musicos.set(r.artist.name, new Set());
      que.forEach((a) => musicos.get(r.artist.name).add(a === "lead vocals" ? "voz principal" : a === "background vocals" ? "coros" : a));
      return;
    }
    const rol = ROLES[r.type];
    if (!rol) return; // fuera derechos, editoriales y demás papeleo
    if (!creditos.has(rol)) creditos.set(rol, new Set());
    creditos.get(rol).add(r.artist.name);
  });
  anota(d.relations);
  const pistas = [];
  for (const m of d.media || []) for (const t of m.tracks || []) {
    pistas.push({ lado: m.position, n: t.number, titulo: t.title, dur: t.length });
    anota(t.recording?.relations);
    for (const w of (t.recording?.relations || []).filter((r) => r.work)) anota(w.work.relations);
  }
  const ordenRoles = ["Música", "Letra", "Composición", "Producción", "Coproducción", "Intérpretes", "Músicos", "Arreglos", "Orquestación", "Dirección", "Grabación", "Ingeniería de sonido", "Sonido", "Mezcla", "Masterización", "Programación", "Dirección de arte", "Diseño", "Diseño gráfico", "Ilustración", "Fotografía", "Otros"];
  if (musicos.size) creditos.set("Músicos", new Set([...musicos].map(([n, q]) => `${n} (${[...q].join(", ")})`)));
  const mmss = (ms) => ms ? `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}` : "";
  const variosDiscos = (d.media || []).length > 1;
  let html = "";
  if (pistas.length) html += `<h3>Canciones</h3><ol class="pistas">${pistas.map((p) =>
    `<li><span class="num">${variosDiscos && /^\d+$/.test(p.n) ? p.lado + "·" : ""}${esc(p.n)}</span><span>${esc(p.titulo)}</span><span class="dur">${mmss(p.dur)}</span></li>`).join("")}</ol>`;
  if (creditos.size) html += `<h3>Créditos</h3><dl class="creditos">${[...creditos].sort((a, b) => ordenRoles.indexOf(a[0]) - ordenRoles.indexOf(b[0])).map(([rol, gente]) =>
    `<dt>${esc(rol)}</dt><dd>${esc([...gente].join(rol === "Músicos" ? " · " : ", "))}</dd>`).join("")}</dl>`;
  const sello = d["label-info"]?.[0];
  if (sello?.label) html += `<p class="ayuda">${esc(sello.label.name)}${sello["catalog-number"] ? " · " + esc(sello["catalog-number"]) : ""}${d.date ? " · " + esc(d.date) : ""}${d.country ? " · " + esc(d.country) : ""}</p>`;
  return html;
}

function rellenar(datos) {
  for (const [k, v] of Object.entries(datos)) {
    const el = $(`#campos [name="${k}"]`);
    if (el && v) el.value = v;
  }
  if (!estado.portadaNueva) pintarPortada();
}

// ---------- Portada: vista previa y foto propia ----------
function avisoPortada(d) {
  const sin = !d.portada && !estado.portadaNueva;
  $("#btn-portada").classList.toggle("destacar", sin);
  $("#nota-portada").textContent = sin
    ? "No he encontrado la portada de esta edición. Pulsa «Poner foto de portada» y hazle una foto o elígela de la galería."
    : "Portada encontrada. Si no es la de tu edición, cámbiala por una foto tuya.";
}
function pintarPortada() {
  const caja = $("#vista-portada");
  const url = estado.portadaNueva || $('#campos [name="portada"]')?.value;
  const titulo = $('#campos [name="titulo"]')?.value || "Sin portada";
  caja.style.backgroundImage = url ? `url("${url}")` : "";
  caja.style.backgroundSize = "cover";
  caja.style.backgroundPosition = "center";
  caja.textContent = "";
  if (!url) caja.innerHTML = portadaGenerada({ titulo, autor: $('#campos [name="autor"]')?.value || $('#campos [name="artista"]')?.value });
}

function reducirImagen(archivo, max = 900) {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = mal;
    img.src = URL.createObjectURL(archivo);
  });
}

$("#foto-portada").onchange = async (e) => {
  const archivo = e.target.files[0];
  e.target.value = "";
  if (!archivo) return;
  try {
    estado.portadaNueva = await reducirImagen(archivo);
    pintarPortada();
  } catch {
    avisar("No se pudo abrir esa imagen");
  }
};

async function subirPortada(id, dataUrl) {
  const ruta = `portadas/${id}-${Date.now().toString(36)}.jpg`;
  const r = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/${ruta}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json" },
    body: JSON.stringify({ message: "Portada: " + id, content: dataUrl.split(",")[1] }),
  });
  if (!r.ok) throw new Error((await r.json()).message || r.status);
  return ruta;
}

// ---------- Búsqueda de portadas: prueba varias fuentes hasta encontrar una ----------
function isbn10(isbn13) {
  if (!/^978\d{10}$/.test(isbn13)) return "";
  const n = isbn13.slice(3, 12);
  const s = n.split("").reduce((t, d, i) => t + Number(d) * (10 - i), 0);
  const c = (11 - (s % 11)) % 11;
  return n + (c === 10 ? "X" : String(c));
}
async function primeraQueExista(urls) {
  for (const u of urls.filter(Boolean)) if (await existeImagen(u)) return u;
  return "";
}
const ajson = (u) => fetch(u).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));

// Guarda en la propia web una copia ligera de una portada externa (esos servidores suelen ser lentos).
// Algunos no permiten copiarla; entonces se sigue usando la suya y no se insiste.
async function copiarPortada(x, col) {
  if (!cfg.token || !cfg.repo || !/^http/.test(x?.portada || "")) return false;
  const origen = x.portada, sinCopia = new Set(JSON.parse(localStorage.getItem("bib-sin-copia") || "[]"));
  if (sinCopia.has(origen)) return false;
  let datos;
  try {
    datos = await new Promise((ok, mal) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onerror = mal;
      setTimeout(mal, 20000);
      img.onload = () => {
        try {
          if (img.naturalWidth < 100) return mal();
          const k = Math.min(1, 600 / img.naturalWidth, 900 / img.naturalHeight);
          const c = document.createElement("canvas");
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          ok(c.toDataURL("image/jpeg", 0.82));
        } catch (e) { mal(e); }
      };
      img.src = portadaGrande(origen);
    });
  } catch {
    localStorage.setItem("bib-sin-copia", JSON.stringify([...sinCopia, origen].slice(-200)));
    return false;
  }
  try {
    const ruta = await subirPortada(x.id, datos);
    const v = vivo(col, x);
    if (!v || v.portada !== origen) return false;
    v.portada = ruta;
    await persistir("Copiar portada: " + v.titulo, col, true);
    return true;
  } catch { return false; }
}

async function buscarPortadaLibro(d) {
  const isbn = (d.isbn || "").replace(/[^0-9X]/gi, "");
  const i10 = isbn10(isbn);
  // 1) portadas de esa edición exacta (por ISBN)
  let url = await primeraQueExista([
    d.portada?.startsWith("portadas/") && d.portada,
    i10 && `https://images-na.ssl-images-amazon.com/images/P/${i10}.01.L.jpg`, // la más rápida
    isbn && `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`,
    d.portada,
    i10 && `https://covers.openlibrary.org/b/isbn/${i10}-L.jpg?default=false`,
  ]);
  if (url) return url.replace("?default=false", "");
  if (!d.titulo) return "";
  // 2) misma obra, otra edición: por título y autor
  const q = encodeURIComponent(`${d.titulo} ${d.autor || ""}`.trim());
  const [ol, ap, gb] = await Promise.all([
    ajson(`https://openlibrary.org/search.json?q=${q}&fields=cover_i&limit=5`),
    ajson(`https://itunes.apple.com/search?term=${q}&media=ebook&limit=5&country=es`),
    ajson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent("intitle:" + d.titulo)}&maxResults=5`),
  ]);
  return primeraQueExista([
    ...(ap.results || []).map((x) => (x.artworkUrl100 || "").replace("100x100bb", "600x600bb")),
    ...(ol.docs || []).filter((x) => x.cover_i).map((x) => `https://covers.openlibrary.org/b/id/${x.cover_i}-L.jpg`),
    ...(gb.items || []).map((x) => (x.volumeInfo.imageLinks?.thumbnail || "").replace("http://", "https://").replace("&edge=curl", "")),
  ]);
}

async function buscarPortadaDisco(d) {
  let url = await primeraQueExista([
    d.portada,
    d.grupo && `https://coverartarchive.org/release-group/${d.grupo}/front-500`,
  ]);
  if (url) return url;
  const q = encodeURIComponent(`${d.artista || ""} ${d.titulo || ""}`.trim());
  if (!q) return "";
  const ap = await ajson(`https://itunes.apple.com/search?term=${q}&entity=album&limit=5&country=es`);
  return primeraQueExista((ap.results || []).map((x) => (x.artworkUrl100 || "").replace("100x100bb", "600x600bb")));
}

// Pide a cada fuente la versión grande de la portada (las guardadas suelen ser miniaturas)
function portadaGrande(u = "") {
  return u
    .replace(/(covers\.openlibrary\.org\/b\/[a-z]+\/[^-]+)-[SM]\.jpg/, "$1-L.jpg")
    .replace(/(books\.google[^"]*?)&zoom=\d/, "$1&zoom=1").replace(/(books\.google[^"]*?)(&fife=[^&]*)?$/, "$1&fife=w800")
    .replace(/\/\d{2,3}x\d{2,3}bb\./, "/1000x1000bb.")
    .replace(/(coverartarchive\.org\/release(?:-group)?\/[^/]+\/front)-(?:250|500)$/, "$1-1200");
}
function portadaHTML(x) {
  if (!x.portada) return portadaGenerada(x);
  const grande = portadaGrande(x.portada);
  return `<img class="portada" loading="lazy" decoding="async" src="${esc(grande)}" alt="" data-orig="${esc(x.portada)}" data-t="${esc(x.titulo)}" data-a="${esc(x.autor || x.artista || "")}" onerror="portadaFallo(this)" onload="if(this.naturalWidth<40)portadaFallo(this)">`;
}
window.portadaFallo = (img) => {
  // si la versión grande no existe, vuelve a la original antes de rendirse
  if (img.dataset.orig && img.src !== img.dataset.orig && !img.dataset.reintento) { img.dataset.reintento = 1; img.src = img.dataset.orig; return; }
  // recién subida: la web publicada tarda un minuto en tenerla, pero el repositorio ya la tiene
  if (img.dataset.orig?.startsWith("portadas/") && cfg.repo && !img.dataset.directo) {
    img.dataset.directo = 1; img.src = `https://raw.githubusercontent.com/${cfg.repo}/HEAD/${img.dataset.orig}`; return;
  }
  img.outerHTML = portadaGenerada({ titulo: img.dataset.t, autor: img.dataset.a });
};

// Portada de reserva bonita (si de verdad no hay ninguna): color según el título
function portadaGenerada(x, extra = "") {
  const t = String(x.titulo || "Sin título");
  let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const tonos = [["#1f2a44", "#f3ede2"], ["#7a3b2e", "#f7efe6"], ["#2f4a3a", "#eef1e8"], ["#e9e2d4", "#1d1d1d"], ["#c9a46a", "#1d1d1d"], ["#141414", "#f2f2f0"], ["#8c96a8", "#141414"]];
  const [fondo, tinta] = tonos[h % tonos.length];
  const autor = x.autor || x.artista || "";
  return `<div class="portada generada ${extra}" style="background:${fondo};color:${tinta}"><b>${esc(t)}</b><small>${esc(autor)}</small></div>`;
}

// Comprueba si existe una imagen (para elegir la portada exacta de la edición)
function existeImagen(url) {
  return new Promise((ok) => {
    const i = new Image();
    i.onload = () => ok(i.naturalWidth > 40 && i.naturalHeight > 40);
    i.onerror = () => ok(false);
    i.src = url;
    setTimeout(() => ok(false), 6000);
  });
}

$("#form-ficha").onsubmit = async (e) => {
  e.preventDefault();
  detenerCamara();
  const datos = Object.fromEntries(new FormData($("#campos").closest("form")));
  delete datos[""];
  const item = {};
  for (const [k] of COLECCIONES[estado.colFicha || estado.col].campos) item[k] = (datos[k] ?? "").trim();
  item.ubicacion = espacioElegido();
  if (!item.titulo) { avisar("Falta el título"); return; }
  const col = estado.colFicha || estado.col;
  const original = estado.editando;
  const id = original?.id || PREFIJO[col] + Date.now().toString(36);
  if (estado.portadaNueva) {
    if (cfg.token && cfg.repo) {
      try { item.portada = await subirPortada(id, estado.portadaNueva); }
      catch (err) { avisar("No se pudo subir la portada: " + err.message); return; }
    } else item.portada = estado.portadaNueva;
  }
  if (original) {
    // solo lo que se ha cambiado en la ficha, sobre la versión viva
    const v = vivo(col, original);
    if (!v) estado.datos[col].push({ ...original, ...item });
    else for (const k of Object.keys(item)) if (item[k] !== String(original[k] ?? "").trim()) v[k] = item[k];
  } else {
    item.id = id;
    item.anadido = new Date().toISOString().slice(0, 10);
    if (estado.deseos) item.deseo = true;
    estado.datos[col].push(item);
  }
  $("#dlg-ficha").close();
  prepararFiltros();
  pintar();
  const eraNuevo = !original;
  await persistir(`${original ? "Editar" : "Añadir"} ${COLECCIONES[col].nombre}: ${item.titulo}`, col);
  if (/^http/.test(item.portada || "")) copiarPortada(vivo(col, { id }), col);
  if (eraNuevo) buscarInfo(vivo(col, { id }) || item, col);
};

// De la lista de deseos a la biblioteca: ya lo has comprado
$("#btn-ya-lo-tengo").onclick = async () => {
  const col = estado.colFicha || estado.col, x = vivo(col, estado.editando);
  if (!x) return;
  delete x.deseo;
  x.anadido = new Date().toISOString().slice(0, 10);
  const espacio = espacioElegido();
  if (espacio) x.ubicacion = espacio;
  $("#dlg-ficha").close();
  pintar();
  avisar(`«${x.titulo}» ya está en tu acervo`);
  await persistir(`Comprado: ${x.titulo}`, col);
};

$("#btn-borrar").onclick = async () => {
  const x = estado.editando;
  if (!x || !confirm(`¿Borrar «${x.titulo}»?`)) return;
  const col = estado.colFicha || estado.col;
  estado.datos[col] = estado.datos[col].filter((y) => y.id !== x.id);
  $("#dlg-ficha").close();
  prepararFiltros();
  pintar();
  await persistir(`Borrar ${COLECCIONES[col].nombre}: ${x.titulo}`, col);
};

$("#btn-cancelar").onclick = () => { detenerCamara(); $("#dlg-ficha").close(); };

// ---------- Búsqueda automática de datos ----------
// Quita la basura que traen algunos títulos: «/a», «(Spanish Edition)», el autor delante…
function limpiarTitulo(t, autor = "") {
  t = String(t || "").replace(/\s*\/\s*[a-z]?\s*$/i, "")
    .replace(/\s*[([]?(spanish|english)[)\]]?\s+edition[)\]]?/gi, "")
    .replace(/\s*-\s*(colou?r\s+)?illustrat\w*.*$/i, "").replace(/\s*[-–(]\s*\d+\s*[.ªº]?\s*edici[oó]n\.?\)?\s*$/i, "").replace(/\s+/g, " ").trim();
  const norma = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/-/g, " ").replace(/\s+/g, " ").toLowerCase();
  const a = norma(String(autor || "").split(",")[0].trim());
  if (a && norma(t).startsWith(a + " ")) t = t.slice(a.length).trim();
  return t;
}
async function buscarLibro(isbn) {
  const d = await buscarLibroFuentes(isbn);
  if (d.titulo && !d.autor) {
    // el autor falta a veces: buscarlo por el título
    try {
      const r = await jsonReintento(`https://openlibrary.org/search.json?title=${encodeURIComponent(d.titulo)}&fields=author_name,title&limit=5`, 2);
      d.autor = (r.docs || []).find((x) => x.author_name)?.author_name?.[0] || "";
    } catch {}
  }
  if (d.titulo) d.titulo = limpiarTitulo(d.titulo, d.autor);
  return d;
}
async function buscarLibroFuentes(isbn) {
  isbn = isbn.replace(/[^0-9Xx]/g, "");
  // 1) Google Books (muy bueno con libros en español)
  try {
    const r = await (await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&country=ES`)).json();
    const v = r.items?.[0]?.volumeInfo;
    if (v) {
      return {
        isbn, titulo: [v.title, v.subtitle].filter(Boolean).join(": "),
        autor: (v.authors || []).join(", "), editorial: v.publisher || "",
        anio: (v.publishedDate || "").slice(0, 4), paginas: v.pageCount || "",
        genero: (v.categories || [])[0] || "",
        portada: (v.imageLinks?.thumbnail || "").replace("http://", "https://").replace("&edge=curl", "") ||
          `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`,
      };
    }
  } catch {}
  // 2) Open Library
  try {
    const r = await (await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`)).json();
    const b = r["ISBN:" + isbn];
    if (b) {
      return {
        isbn, titulo: b.title, autor: (b.authors || []).map((a) => a.name).join(", "),
        editorial: (b.publishers || [])[0]?.name || "", anio: (b.publish_date || "").match(/\d{4}/)?.[0] || "",
        paginas: b.number_of_pages || "", portada: b.cover?.medium || "",
      };
    }
  } catch {}
  // 3) Open Library (búsqueda general) y Google Books sin filtro
  try {
    const r = await (await fetch(`https://openlibrary.org/search.json?isbn=${isbn}&fields=title,author_name,publisher,first_publish_year,number_of_pages_median,cover_i`)).json();
    const b = r.docs?.[0];
    if (b) {
      return {
        isbn, titulo: b.title, autor: (b.author_name || []).join(", "), editorial: (b.publisher || [])[0] || "",
        anio: b.first_publish_year || "", paginas: b.number_of_pages_median || "",
        portada: b.cover_i ? `https://covers.openlibrary.org/b/id/${b.cover_i}-M.jpg` : "",
      };
    }
  } catch {}
  try {
    const r = await (await fetch(`https://www.googleapis.com/books/v1/volumes?q=${isbn}`)).json();
    const v = r.items?.find((i) => (i.volumeInfo.industryIdentifiers || []).some((x) => x.identifier === isbn))?.volumeInfo;
    if (v) return { isbn, titulo: v.title, autor: (v.authors || []).join(", "), editorial: v.publisher || "",
      anio: (v.publishedDate || "").slice(0, 4), portada: (v.imageLinks?.thumbnail || "").replace("http://", "https://") };
  } catch {}
  const i10 = isbn10(isbn);
  if (i10) try {
    const r = await (await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${i10}&country=ES`)).json();
    const v = r.items?.[0]?.volumeInfo;
    if (v) return { isbn, titulo: [v.title, v.subtitle].filter(Boolean).join(": "), autor: (v.authors || []).join(", "),
      editorial: v.publisher || "", anio: (v.publishedDate || "").slice(0, 4), paginas: v.pageCount || "",
      portada: (v.imageLinks?.thumbnail || "").replace("http://", "https://") };
  } catch {}
  return { isbn };
}
function isbn10(i) {
  if (!/^978\d{10}$/.test(i)) return "";
  const n = i.slice(3, 12), s = [...n].reduce((t, d, k) => t + d * (10 - k), 0), c = (11 - (s % 11)) % 11;
  return n + (c === 10 ? "X" : c);
}

// Un mismo código se escribe de varias formas: UPC-A de 12 cifras o EAN-13 con un 0 delante
const sinCeros = (c) => String(c || "").replace(/\D/g, "").replace(/^0+/, "");
function variantesCodigo(c) {
  const n = sinCeros(c);
  return [...new Set([c, n, n.padStart(12, "0"), n.padStart(13, "0")])].filter((x) => x.length >= 8);
}

async function buscarITunes(limpio) {
  const esCodigo = /^\d{8,14}$/.test(limpio);
  let r = { results: [] };
  if (esCodigo) {
    for (const v of variantesCodigo(limpio)) {
      r = await (await fetch(`https://itunes.apple.com/lookup?upc=${v}&entity=album&country=es`)).json().catch(() => ({}));
      if (r.results?.length) break;
    }
  } else {
    r = await (await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(limpio)}&entity=album&limit=8&country=es`)).json();
  }
  return (r.results || []).filter((x) => x.collectionName).map((x) => ({
    titulo: x.collectionName,
    artista: x.artistName,
    anio: (x.releaseDate || "").slice(0, 4),
    sello: (x.copyright || "").replace(/^[℗©]\s*\d{4}\s*/, ""),
    codigo: esCodigo ? limpio : "",
    genero: x.primaryGenreName || "",
    portada: (x.artworkUrl100 || "").replace("100x100bb", "600x600bb"),
  }));
}

async function buscarDiscos(consulta) {
  const limpio = consulta.trim();
  let fallo = false;
  const mb = await buscarMusicBrainz(limpio).catch(() => { fallo = true; return []; });
  if (mb.length) return mb;
  const it = await buscarITunes(limpio).catch(() => []);
  if (!it.length && fallo) throw new Error("ocupado");
  return it;
}

async function buscarMusicBrainz(limpio) {
  const esCodigo = /^\d{8,14}$/.test(limpio);
  const q = esCodigo ? variantesCodigo(limpio).map((v) => `barcode:${v}`).join(" OR ") : limpio;
  const url = `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(q)}&fmt=json&limit=8`;
  // MusicBrainz responde «ocupado» muy a menudo: reintentar con paciencia en vez de rendirse
  let resp;
  for (let i = 0; i < 6; i++) {
    resp = await fetch(url).catch(() => null);
    if (resp?.ok) break;
    if (i === 1) { const m = $("#estado-busqueda"); if (m) m.textContent = "La base de datos de discos está ocupada, sigo intentándolo…"; }
    await new Promise((ok) => setTimeout(ok, 1000 + i * 800));
  }
  if (!resp?.ok) throw new Error("musicbrainz ocupado");
  const r = await resp.json();
  // con un código, quedarse SOLO con las ediciones que tienen exactamente ese código de barras
  const lista = (r.releases || []).filter((x) => !esCodigo || sinCeros(x.barcode) === sinCeros(limpio));
  return lista.map((x) => ({
    titulo: x.title,
    artista: (x["artist-credit"] || []).map((a) => a.name + (a.joinphrase || "")).join(""),
    anio: (x.date || "").slice(0, 4),
    sello: x["label-info"]?.[0]?.label?.name || "",
    codigo: x.barcode || "",
    formato: formatoMB(x.media?.[0]?.format),
    portada: `https://coverartarchive.org/release/${x.id}/front-500`,
    grupo: x["release-group"]?.id || "",
    mbid: x.id,
    pais: x.country || "",
  }));
}

function formatoMB(f = "") {
  if (/vinyl|12"|7"|10"/i.test(f)) return /7"/.test(f) ? "Single" : "Vinilo";
  if (/cd/i.test(f)) return "CD";
  if (/cassette/i.test(f)) return "Casete";
  return f ? "Otro" : "";
}

async function buscar() {
  const v = $("#codigo").value.trim();
  if (!v) return;
  const msg = $("#estado-busqueda");
  msg.textContent = "Buscando…";
  $("#resultados").innerHTML = "";
  try {
    if (estado.col === "libros" && /[a-záéíóúñü]/i.test(v.replace(/\b(isbn|x)\b/gi, ""))) {
      return buscarEdicionesLibro(v);
    }
    if (estado.col === "libros") {
      const limpio = v.replace(/[^0-9Xx]/g, "");
      if (/^\d{12,13}$/.test(limpio) && !/^97[89]/.test(limpio)) {
        msg.innerHTML = `Este código no es de un libro (los ISBN empiezan por 978 o 979). ¿Es un disco? <button type="button" id="ir-discos">Buscarlo en Discos</button>`;
        $("#ir-discos").onclick = () => {
          $("#dlg-ficha").close();
          document.querySelector('.tab[data-col="discos"]').click();
          abrirFicha(null);
          $("#codigo").value = limpio;
          buscar();
        };
        return;
      }
      const d = await buscarLibro(v);
      const isbn = d.isbn || limpio;
      d.isbn = isbn;
      if (d.titulo) {
        msg.textContent = `Encontrado: ${d.titulo}. Buscando la portada…`;
        d.portada = await buscarPortadaLibro(d);
      }
      rellenar(d);
      avisoPortada(d);
      if (d.titulo) msg.textContent = d.portada ? `Encontrado: ${d.titulo}, con portada. Pulsa Guardar.` : `Encontrado: ${d.titulo}. No hay portada en internet: pon una foto.`;
      else msg.innerHTML = `Este libro aún no está en ninguna base de datos pública (pasa con ediciones muy recientes).
        Escribe el título (y el autor) arriba y pulsa Buscar para ver sus ediciones. <a href="https://www.google.com/search?q=isbn+${encodeURIComponent(limpio)}" target="_blank" rel="noopener">Buscar el ISBN en Google</a>`;
    } else {
      const res = await buscarDiscos(v);
      if (!res.length) {
        const n = v.replace(/\D/g, "");
        msg.innerHTML = /^\d{8,14}$/.test(n)
          ? `El código ${n} es correcto, pero esa edición aún no está en las bases de datos públicas de discos.
             Escribe «artista álbum» aquí arriba y pulsa Buscar. <a href="https://www.discogs.com/search/?q=${n}&type=all" target="_blank" rel="noopener">Ver el código en Discogs</a>`
          : "No lo he encontrado. Prueba con «artista álbum» o rellénalo a mano.";
        return;
      }
      $("#resultados").innerHTML = "";
      const porCodigo = /^\d{8,14}$/.test(v.replace(/\D/g, "")) && v.replace(/\D/g, "").length === v.trim().length;
      if (porCodigo) {
        msg.textContent = `Encontrado: ${res[0].titulo}. Buscando la portada…`;
        res[0].portada = await buscarPortadaDisco(res[0]);
        rellenar(res[0]);
        avisoPortada(res[0]);
        msg.textContent = res.length > 1
          ? `Encontrado: ${res[0].titulo}. Si tu edición es otra, elígela aquí abajo:`
          : `Encontrado: ${res[0].titulo}. Revisa y pulsa Guardar.`;
        if (res.length === 1) return;
      } else msg.textContent = "Elige la edición que tienes:";
      for (const d of res) {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = `<img src="${esc(d.portada)}" onerror="this.style.visibility='hidden'" alt=""><span><b>${esc(d.titulo)}</b> — ${esc(d.artista)}<br><small>${[d.anio, d.formato, d.sello, d.pais].filter(Boolean).map(esc).join(" · ")}</small></span>`;
        b.onclick = async () => {
          $("#resultados").innerHTML = "";
          msg.textContent = "Buscando la portada…";
          d.portada = await buscarPortadaDisco(d);
          rellenar(d);
          avisoPortada(d);
          msg.textContent = d.portada ? "Listo, con portada. Pulsa Guardar." : "No hay portada en internet: pon una foto.";
        };
        $("#resultados").append(b);
      }
    }
  } catch (e) {
    msg.innerHTML = e.message === "ocupado"
      ? `La base de datos de discos está saturada ahora mismo. <button type="button" id="reintentar">Volver a buscar</button>`
      : "Error al buscar. Comprueba la conexión o rellena a mano.";
    const r = $("#reintentar"); if (r) r.onclick = buscar;
  }
}
// ---------- Libros sin código: buscar por título (y año) y elegir la edición ----------
const IDIOMAS = { spa: "español", eng: "inglés", cat: "catalán", fre: "francés", ger: "alemán", ita: "italiano", por: "portugués", glg: "gallego", baq: "euskera" };
async function jsonReintento(url, veces = 3) {
  for (let i = 0; i < veces; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await new Promise((ok) => setTimeout(ok, 700 * (i + 1)));
  }
  return {};
}
async function buscarEdicionesLibro(texto) {
  const msg = $("#estado-busqueda");
  const anio = (texto.match(/\b(1[4-9]\d\d|20\d\d)\b/) || [])[1];
  const titulo = texto.replace(/\b(1[4-9]\d\d|20\d\d)\b/, "").trim();
  msg.textContent = "Buscando ediciones…";
  const ediciones = [];
  const anioDe = (t) => (String(t || "").match(/\d{4}/) || [""])[0];

  // Open Library: las obras que coinciden y TODAS sus ediciones (también las antiguas sin ISBN)
  const ol = (async () => {
    // obras que coinciden, pidiendo primero las que tienen edición en castellano
    const [es, todas] = await Promise.all([
      jsonReintento(`https://openlibrary.org/search.json?q=${encodeURIComponent(titulo + " language:spa")}&fields=key,title,author_name&limit=3`),
      jsonReintento(`https://openlibrary.org/search.json?q=${encodeURIComponent(titulo)}&fields=key,title,author_name&limit=3&lang=es`),
    ]);
    const vistasObra = new Set();
    const r = { docs: [...(es.docs || []), ...(todas.docs || [])].filter((w) => !vistasObra.has(w.key) && vistasObra.add(w.key)).slice(0, 4) };
    await Promise.all((r.docs || []).map(async (w) => {
      const e = await jsonReintento(`https://openlibrary.org${w.key}/editions.json?limit=1000`);
      for (const x of e.entries || []) ediciones.push({
        titulo: limpiarTitulo(x.title || w.title, (w.author_name || [])[0]), autor: (w.author_name || []).join(", "),
        editorial: (x.publishers || [])[0] || "", anio: anioDe(x.publish_date),
        paginas: x.number_of_pages || "", isbn: (x.isbn_13 || x.isbn_10 || [])[0] || "",
        idioma: IDIOMAS[(x.languages?.[0]?.key || "").split("/").pop()] || "",
        portada: x.covers?.[0] > 0 ? `https://covers.openlibrary.org/b/id/${x.covers[0]}-M.jpg` : "",
      });
    }));
  })().catch(() => {});
  // Google Books: cada resultado ya es una edición concreta
  const gb = (async () => {
    const base = "https://www.googleapis.com/books/v1/volumes?printType=books&maxResults=40&country=ES&q=";
    const resp = await Promise.all([
      jsonReintento(base + encodeURIComponent(titulo) + "&langRestrict=es", 2),   // solo en castellano, también por autor
      jsonReintento(base + encodeURIComponent("intitle:" + titulo) + "&langRestrict=es", 2),
      jsonReintento(base + encodeURIComponent("intitle:" + titulo), 2),           // cualquier idioma
    ]);
    for (const i of resp.flatMap((r) => r.items || [])) {
      const v = i.volumeInfo;
      ediciones.push({
        titulo: limpiarTitulo(v.title + (v.subtitle ? ": " + v.subtitle : ""), (v.authors || [])[0]), autor: (v.authors || []).join(", "),
        editorial: v.publisher || "", anio: anioDe(v.publishedDate), paginas: v.pageCount || "",
        isbn: (v.industryIdentifiers || []).find((x) => x.type === "ISBN_13")?.identifier || "",
        idioma: { es: "español", en: "inglés", ca: "catalán", fr: "francés" }[v.language] || "",
        portada: (v.imageLinks?.thumbnail || "").replace("http://", "https://"),
      });
    }
  })().catch(() => {});
  await Promise.all([ol, gb]);

  // quitar repetidas, filtrar por año si se escribió, y poner primero las ediciones en español
  const vistas = new Set();
  let lista = ediciones.filter((e) => {
    const k = [e.titulo, e.editorial, e.anio].join("|").toLowerCase().normalize("NFD").replace(/[^a-z0-9|]/g, "");
    if (vistas.has(k)) return false; vistas.add(k); return true;
  });
  if (anio) {
    const cerca = lista.filter((e) => e.anio && Math.abs(e.anio - anio) <= 1);
    if (cerca.length) lista = cerca;
  }
  // el autor con más ediciones suele ser «el de verdad» (Brontë frente a adaptaciones raras)
  const primerAutor = (e) => (e.autor || "").split(",")[0].trim().toLowerCase();
  const cuenta = {};
  lista.forEach((e) => { const a = primerAutor(e); if (a) cuenta[a] = (cuenta[a] || 0) + 1; });
  const nota = (e) => (e.idioma === "español" ? 2 : 0) + (cuenta[primerAutor(e)] || 0) / lista.length * 3 + (e.portada ? 0.3 : 0);
  lista.sort((a, b) => nota(b) - nota(a) || (a.anio || 9999) - (b.anio || 9999));
  lista = lista.slice(0, 40);
  if (!lista.length) { msg.textContent = "No he encontrado ediciones. Prueba con otro título, o rellénalo a mano abajo."; return; }
  msg.textContent = `${lista.length} ediciones${anio ? " de " + anio + " o cerca" : ""}. Elige la tuya:`;
  const caja = $("#resultados");
  for (const d of lista) {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `${d.portada ? `<img src="${esc(d.portada)}" alt="" loading="lazy" onerror="this.outerHTML='<span class=sin-img></span>'">` : `<span class="sin-img"></span>`}
      <span><b>${esc(d.titulo)}</b><br><small>${esc([d.autor, d.editorial, d.anio, d.idioma].filter(Boolean).join(" · "))}</small></span>`;
    b.onclick = () => {
      caja.innerHTML = "";
      rellenar(d);
      avisoPortada(d);
      msg.textContent = d.portada ? `Listo: ${d.titulo} (${d.anio || "sin año"}). Pulsa Guardar.` : "Edición elegida. No tiene portada en internet: pon una foto de la tuya.";
    };
    caja.append(b);
  }
}

$("#btn-buscar-codigo").onclick = buscar;
$("#codigo").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); buscar(); } });

// ---------- Escáner de códigos de barras ----------
// Usa el escáner del navegador si sabe leer códigos de libros/discos (EAN/UPC);
// si no (iPhone, iPad, Firefox…), carga un lector compatible.
const FORMATOS = ["ean_13", "ean_8", "upc_a", "upc_e"];
let detector = null;
async function obtenerDetector() {
  if (detector) return detector;
  try {
    const nativos = await window.BarcodeDetector?.getSupportedFormats();
    if (nativos && FORMATOS.every((f) => nativos.includes(f))) {
      return (detector = new window.BarcodeDetector({ formats: FORMATOS }));
    }
  } catch {}
  $("#estado-busqueda").textContent = "Preparando el escáner…";
  const mod = await import("https://fastly.jsdelivr.net/npm/barcode-detector@3.2.6/dist/es/ponyfill.js");
  return (detector = new mod.BarcodeDetector({ formats: FORMATOS }));
}

// Pitido de escáner de supermercado (generado, sin archivos de sonido)
let audio = null;
function prepararPitido() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    // un sonido mudo y cortísimo deja el audio listo en iOS
    const o = audio.createOscillator(), g = audio.createGain();
    g.gain.value = 0; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.01);
  } catch {}
}
function pitido() {
  try {
    prepararPitido();
    const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
    o.type = "square"; o.frequency.value = 2200;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.005);
    g.gain.setValueAtTime(0.12, t + 0.11);
    g.gain.linearRampToValueAtTime(0, t + 0.13);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.14);
  } catch {}
}

function codigoLeido(valor) {
  detenerCamara();
  $("#codigo").value = valor;
  $("#estado-busqueda").textContent = "Código leído: " + valor;
  if (navigator.vibrate) navigator.vibrate(80);
  pitido();
  buscar();
}

let flujo = null;
// Comprueba el dígito de control de EAN-13, EAN-8 y UPC-A: descarta lecturas a medias
function codigoValido(c) {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(c)) return false;
  const d = c.split("").map(Number), control = d.pop();
  const suma = d.reverse().reduce((t, n, i) => t + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (suma % 10)) % 10 === control;
}

async function escanear() {
  if (flujo) { detenerCamara(); return; }
  const msg = $("#estado-busqueda");
  const det = await obtenerDetector();
  const video = $("#camara");
  flujo = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  });
  // enfoque continuo y algo de zoom si la cámara lo permite (ayuda mucho a leer de cerca)
  const pista = flujo.getVideoTracks()[0];
  try {
    const cap = pista.getCapabilities?.() || {};
    const ajustes = {};
    if (cap.focusMode?.includes("continuous")) ajustes.focusMode = "continuous";
    if (cap.zoom) ajustes.zoom = Math.min(cap.zoom.max, Math.max(cap.zoom.min, 1.5));
    if (Object.keys(ajustes).length) await pista.applyConstraints({ advanced: [ajustes] });
  } catch {}
  video.srcObject = flujo;
  video.muted = true;
  video.setAttribute("playsinline", "");
  video.hidden = false;
  $("#visor").hidden = false;
  await video.play();
  $("#btn-escanear").classList.add("activo"); $("#btn-escanear span").textContent = "Parar";
  msg.textContent = "Pon el código de barras dentro del recuadro, a un palmo, con buena luz.";

  const lienzo = document.createElement("canvas");
  const ctx = lienzo.getContext("2d", { willReadFrequently: true });
  let ultimo = "", repeticiones = 0, vuelta = 0;
  const bucle = async () => {
    if (!flujo) return;
    if (video.readyState >= 2 && video.videoWidth) {
      // alterna: zona central ampliada (donde está el recuadro) e imagen completa
      const w = video.videoWidth, h = video.videoHeight;
      let fuente = video;
      if (vuelta++ % 3 !== 2) {
        const cw = Math.round(w * 0.8), ch = Math.round(h * 0.45);
        lienzo.width = cw; lienzo.height = ch;
        ctx.drawImage(video, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, cw, ch);
        fuente = lienzo;
      }
      const codigos = await det.detect(fuente).catch(() => []);
      const bueno = codigos.map((c) => c.rawValue).find(codigoValido);
      if (bueno && flujo) {
        // pide dos lecturas iguales seguidas para no equivocarse de número
        repeticiones = bueno === ultimo ? repeticiones + 1 : 1;
        ultimo = bueno;
        if (repeticiones >= 2) return codigoLeido(bueno);
      }
    }
    setTimeout(bucle, 90);
  };
  bucle();
}
function detenerCamara() {
  flujo?.getTracks().forEach((t) => t.stop());
  flujo = null;
  $("#camara").hidden = true;
  $("#visor").hidden = true;
  $("#btn-escanear").classList.remove("activo"); $("#btn-escanear span").textContent = "Escanear";
}
$("#dlg-ficha").addEventListener("close", detenerCamara);
$("#btn-escanear").onclick = () => (prepararPitido(), escanear()).catch((e) => {
  detenerCamara();
  $("#estado-busqueda").textContent = "No se pudo abrir la cámara (" + (e.message || e) + "). Prueba con «Hacer foto».";
});

// Plan B: hacer una foto con la cámara del sistema y leer el código de la foto
$("#foto").onchange = async (e) => {
  const archivo = e.target.files[0];
  e.target.value = "";
  if (!archivo) return;
  const msg = $("#estado-busqueda");
  msg.textContent = "Leyendo la foto…";
  try {
    const det = await obtenerDetector();
    const img = await createImageBitmap(archivo);
    const codigos = await det.detect(img);
    const bueno = codigos.map((c) => c.rawValue).find(codigoValido);
    if (bueno) codigoLeido(bueno);
    else msg.textContent = "No encuentro el código en la foto. Hazla más cerca y recta, o escribe el número.";
  } catch (err) {
    msg.textContent = "No se pudo leer la foto. Escribe el número que hay bajo el código.";
  }
};

// ---------- Ajustes ----------
$("#btn-ajustes").onclick = () => {
  $("#cfg-repo").value = cfg.repo;
  $("#cfg-token").value = cfg.token;
  $("#cfg-lector").checked = usaLector();
  $("#dlg-ajustes").showModal();
};
$("#form-ajustes").onsubmit = (e) => {
  if (e.submitter?.value !== "ok") return;
  localStorage.setItem("bib-repo", $("#cfg-repo").value.trim());
  localStorage.setItem("bib-token", $("#cfg-token").value.trim());
  localStorage.setItem("bib-lector", $("#cfg-lector").checked ? "1" : "");
  modoEdicion();
  avisar("Ajustes guardados");
  subirPendientes();
};
$("#btn-descargar").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(estado.datos[estado.col], null, 2)], { type: "application/json" }));
  a.download = estado.col + ".json";
  a.click();
};

// ---------- Varios ----------
let tAviso;
function avisar(t, ms = 4500) {
  const el = $("#aviso");
  el.textContent = t;
  el.hidden = false;
  clearTimeout(tAviso);
  tAviso = setTimeout(() => (el.hidden = true), ms);
}

document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
  estado.col = t.dataset.col;
  estado.espacio = "";
  $("#buscar").value = "";
  prepararVistas();
  prepararFiltros();
  pintar();
}));
["#buscar", "#filtro-genero", "#filtro-extra", "#orden"].forEach((s) => $(s).addEventListener("input", pintar));
$("#btn-anadir").onclick = () => {
  prepararPitido(); // el sonido hay que «desbloquearlo» con un toque, sobre todo en iPhone/iPad
  abrirFicha(null);
  // al añadir, la cámara se abre sola para escanear
  if (usaLector()) { $("#estado-busqueda").textContent = "Dispara con el lector al código de barras."; return; }
  if (cfg.token && navigator.mediaDevices?.getUserMedia) escanear().catch((e) => {
    detenerCamara();
    $("#estado-busqueda").textContent = "No se pudo abrir la cámara. Pulsa Escanear, usa «Leer foto» o escribe el título.";
  });
};

// ---------- Lector de códigos USB / Bluetooth ----------
// El aparato «teclea» el código a toda velocidad (y casi siempre Intro). Se reconoce por la rapidez,
// esté donde esté el cursor; así basta con apuntar y disparar.
const usaLector = () => localStorage.getItem("bib-lector") === "1";
const lector = { digitos: "", ultima: 0, reloj: 0, campo: null, antes: "", tragarIntro: 0, ocupado: false };
const HUECO_LECTOR = 90; // ms entre teclas: nadie teclea 8 o más cifras seguidas así de rápido
// los códigos de libro traen a veces 2 o 5 cifras de más (el precio)
const recortarCodigo = (c) => (codigoValido(c) ? c : c.length > 13 && codigoValido(c.slice(0, 13)) ? c.slice(0, 13) : "");
function terminarRafaga() {
  clearTimeout(lector.reloj);
  const codigo = recortarCodigo(lector.digitos), larga = lector.digitos.length >= 8;
  lector.digitos = "";
  if (!larga || $("#dlg-ajustes").open) return false;
  // lo que ha «tecleado» en una casilla cualquiera se deshace
  if (lector.campo) { lector.campo.value = lector.antes; lector.campo.dispatchEvent(new Event("input", { bubbles: true })); }
  lector.tragarIntro = performance.now() + 400;
  if (codigo) leidoConLector(codigo);
  else if ($("#dlg-ficha").open) $("#estado-busqueda").textContent = "No se ha leído bien. Dispara otra vez.";
  else avisar("No se ha leído bien. Dispara otra vez.");
  return true;
}
addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const ahora = performance.now();
  // por la posición de la tecla: así da igual el idioma del teclado
  const cifra = (/^(?:Digit|Numpad)(\d)$/.exec(e.code) || /^(\d)$/.exec(e.key) || [])[1];
  if (cifra !== undefined && !e.repeat) {
    if (!lector.digitos || ahora - lector.ultima > HUECO_LECTOR) {
      const c = document.activeElement;
      lector.digitos = "";
      lector.campo = c?.matches?.("input:not([type=range]):not([type=checkbox]), textarea") ? c : null;
      lector.antes = lector.campo?.value ?? "";
    }
    lector.digitos += cifra;
    lector.ultima = ahora;
    clearTimeout(lector.reloj);
    lector.reloj = setTimeout(terminarRafaga, 150); // por si el lector no manda Intro
  } else if (e.key === "Enter" || e.key === "Tab") {
    const rapido = ahora - lector.ultima <= HUECO_LECTOR && lector.digitos.length >= 8;
    if ((rapido && terminarRafaga()) || ahora < lector.tragarIntro) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
}, true);
async function leidoConLector(codigo) {
  if (!cfg.token) { avisar("Para añadir desde este aparato falta la clave de GitHub, en ⚙️ Ajustes."); return; }
  localStorage.setItem("bib-lector", "1");
  const dlg = $("#dlg-ficha"), msg = $("#estado-busqueda");
  const editando = dlg.open && estado.editando && !dlg.classList.contains("modo-lectura");
  if (editando) { alert("Guarda o cancela los cambios antes de escanear otro."); return; }
  if (dlg.open && !estado.editando) {
    if ($('#campos [name="titulo"]').value.trim()) { msg.textContent = "Guarda este antes de escanear el siguiente."; msg.scrollIntoView({ block: "center" }); return; }
  }
  if (lector.ocupado) { if (dlg.open) msg.textContent = "Espera un momento, sigo buscando el anterior…"; else avisar("Espera un momento, sigo buscando el anterior…"); return; }
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  const col = /^97[89]/.test(codigo) && codigo.length === 13 ? "libros" : "discos";
  if (estado.col !== col) document.querySelector(`.tab[data-col="${col}"]`).click();
  const campo = col === "libros" ? "isbn" : "codigo";
  const repetido = enModo(col).find((x) => sinCeros(x[campo]) === sinCeros(codigo));
  if (repetido) { abrirFicha(repetido); $("#ficha-titulo").textContent = estado.deseos ? "Ya está en tu lista" : "Este ya lo tienes"; return; }
  abrirFicha(null);
  $("#codigo").value = codigo;
  lector.ocupado = true;
  try { await buscar(); } finally { lector.ocupado = false; }
  // con el libro encontrado, Intro o espacio ya guardan
  if (dlg.open && !estado.editando && $('#campos [name="titulo"]').value.trim()) $("#btn-guardar").focus({ preventScroll: true });
}

// ---------- Vista anillo 3D (discos) ----------
const anillo = { giro: 0, vel: 0, items: [], radio: 300, paso: 10, arrastre: null, movido: 0, raf: 0 };
const sinMovimiento = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Color principal de la portada para el canto (con reserva si la imagen no deja leerse)
const coloresLomo = new Map();
function colorLomo(x) {
  const clave = x.portada || x.titulo || "";
  if (!coloresLomo.has(clave)) coloresLomo.set(clave, new Promise((ok) => {
    const reserva = () => { const m = portadaGenerada(x).match(/background:([^;]+);color:([^"]+)/); ok([m[1], m[2]]); };
    if (!x.portada) return reserva();
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onerror = reserva;
    img.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = c.height = 24;
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        // agrupa los píxeles en cubos de color y elige el más frecuente, premiando los colores vivos
        const cubos = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gg = d[i + 1], bb = d[i + 2];
          const k = (r >> 5) << 6 | (gg >> 5) << 3 | (bb >> 5);
          const sat = Math.max(r, gg, bb) - Math.min(r, gg, bb);
          const e = cubos.get(k) || { n: 0, p: 0, r: 0, g: 0, b: 0 };
          e.n++; e.p += 1 + sat / 128; e.r += r; e.g += gg; e.b += bb; cubos.set(k, e);
        }
        const m = [...cubos.values()].sort((a, b) => b.p - a.p)[0];
        const [r, gg, bb] = [m.r / m.n, m.g / m.n, m.b / m.n].map(Math.round);
        const luz = (0.299 * r + 0.587 * gg + 0.114 * bb) / 255;
        ok([`rgb(${r},${gg},${bb})`, luz > 0.6 ? "#141414" : "#fafafa"]);
      } catch { reserva(); }
    };
    img.src = x.portada;
  }));
  return coloresLomo.get(clave);
}

function pintarAnillo(items, def) {
  const lista = $("#lista");
  lista.innerHTML = `<div class="escena"><div class="rueda"></div></div>
    <div class="rotulo" aria-live="polite"><b></b><span></span></div>
    <p class="pista">Desliza para girar · toca un disco para abrirlo</p>`;
  const rueda = lista.querySelector(".rueda");
  anillo.items = items.map((x) => {
    const b = document.createElement("button");
    b.className = "item";
    b.setAttribute("aria-label", `${x.titulo} — ${def.autor(x) || ""}`);
    b.innerHTML = portadaHTML(x);
    // grosor de la funda: cantos y trasera
    b.insertAdjacentHTML("beforeend", '<span class="canto izq"></span><span class="canto der"></span><span class="canto sup"></span><span class="canto inf"></span><span class="trasera"></span>');
    const lomo = `<i>${esc(x.artista || "")}</i><b>${esc(x.titulo || "")}</b>`;
    b.querySelectorAll(".canto.izq, .canto.der").forEach((c) => (c.innerHTML = lomo));
    colorLomo(x).then(([fondo, tinta]) => { b.style.setProperty("--lomo", fondo); b.style.setProperty("--lomo-tinta", tinta); });
    if (x.portada) b.querySelector(".trasera").style.backgroundImage = `url("${x.portada.replace(/"/g, "%22")}")`;
    else b.querySelector(".trasera").textContent = x.titulo;
    b.onclick = () => { if (anillo.movido < 6) abrirFicha(x); };
    rueda.append(b);
    return { el: b, x };
  });
  medirAnillo();
  dibujarAnillo();
}

function medirAnillo() {
  const n = Math.max(anillo.items.length, 1);
  const lado = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--disco")) || 140;
  const ancho = $("#lista").clientWidth || innerWidth;
  anillo.paso = 360 / n;
  // radio según cuántos discos haya, sin salirse de la pantalla
  anillo.radio = Math.min(ancho * 0.42, Math.max(lado * 1.2, (n * lado * 0.32) / (2 * Math.PI)));
}

function dibujarAnillo() {
  const lista = $("#lista");
  if (!lista.classList.contains("anillo")) return;
  const rueda = lista.querySelector(".rueda");
  rueda.style.transform = `rotateX(-14deg) rotateY(${anillo.giro}deg)`;
  let mejor = null, dist = 999;
  anillo.items.forEach(({ el, x }, i) => {
    const a = i * anillo.paso;
    el.style.transform = `rotateY(${a}deg) translateZ(${anillo.radio}px) rotateY(90deg)`;
    // el disco que mira de frente a la derecha es el "seleccionado"
    const rel = ((a + anillo.giro - 90) % 360 + 540) % 360 - 180;
    if (Math.abs(rel) < dist) { dist = Math.abs(rel); mejor = x; }
  });
  const r = lista.querySelector(".rotulo");
  if (mejor && r.dataset.id !== mejor.id) {
    r.dataset.id = mejor.id;
    r.querySelector("b").textContent = mejor.titulo;
    r.querySelector("span").textContent = [mejor.artista, mejor.anio].filter(Boolean).join(" · ");
  }
}

function inercia() {
  anillo.raf = 0;
  if (anillo.arrastre || Math.abs(anillo.vel) < 0.02) return;
  anillo.giro += anillo.vel;
  anillo.vel *= 0.95;
  dibujarAnillo();
  anillo.raf = requestAnimationFrame(inercia);
}
function empujar(v) {
  anillo.vel = sinMovimiento ? 0 : v;
  if (sinMovimiento) { anillo.giro += v * 8; dibujarAnillo(); return; }
  if (!anillo.raf) anillo.raf = requestAnimationFrame(inercia);
}

$("#lista").addEventListener("pointerdown", (e) => {
  if (!$("#lista").classList.contains("anillo")) return;
  anillo.arrastre = { x: e.clientX, t: e.timeStamp };
  anillo.movido = 0;
  anillo.vel = 0;
});
addEventListener("pointermove", (e) => {
  const d = anillo.arrastre;
  if (!d) return;
  const dx = e.clientX - d.x;
  anillo.movido += Math.abs(dx);
  anillo.giro += dx * 0.25;
  anillo.vel = (dx * 0.25) / Math.max(1, e.timeStamp - d.t) * 16;
  d.x = e.clientX; d.t = e.timeStamp;
  dibujarAnillo();
});
addEventListener("pointerup", () => {
  if (!anillo.arrastre) return;
  anillo.arrastre = null;
  empujar(anillo.vel);
});
addEventListener("pointercancel", () => { anillo.arrastre = null; });
$("#lista").addEventListener("wheel", (e) => {
  if (!$("#lista").classList.contains("anillo")) return;
  e.preventDefault();
  empujar(anillo.vel + (e.deltaY + e.deltaX) * 0.02);
}, { passive: false });
addEventListener("keydown", (e) => {
  if (!$("#lista").classList.contains("anillo") || document.querySelector("dialog[open]")) return;
  if (e.key === "ArrowLeft") empujar(-2.5);
  if (e.key === "ArrowRight") empujar(2.5);
});
addEventListener("resize", () => { if ($("#lista").classList.contains("anillo")) { medirAnillo(); dibujarAnillo(); } });

// ---------- Vista estantería 3D ----------
// Todo depende solo de la distancia al centro, de forma continua: así no hay saltos ni retrasos
let leyendas = [], leyendaDe = null, giroPedido = 0;
const entre = (v, a, b) => Math.max(a, Math.min(b, v));
const pasoEstante = (els) => (els.length > 1 ? els[1].offsetLeft - els[0].offsetLeft : els[0].offsetWidth);
function girarEstante() {
  const lista = $("#lista");
  if (!lista.classList.contains("estante")) return;
  const els = [...lista.querySelectorAll(".item")], ley = lista.querySelector(".leyenda");
  if (ley) ley.hidden = !els.length;
  if (!els.length) return;
  const ancho = els[0].offsetWidth, paso = pasoEstante(els), alto = els[0].offsetHeight, arriba = els[0].offsetTop;
  const primero = els[0].offsetLeft + ancho / 2, centro = lista.scrollLeft + lista.clientWidth / 2;
  // hueco que se abre alrededor del centro para que dos portadas se crucen sin taparse
  const hueco = Math.max(0, (ancho * 0.95 - paso) / 2);
  let cerca = 0, sCerca = Infinity;
  els.forEach((el, i) => {
    const dx = primero + i * paso - centro, s = dx / paso, lejos = Math.abs(s);
    if (lejos < Math.abs(sCerca)) { cerca = i; sCerca = s; }
    const libro = el.firstElementChild;
    const giro = entre(dx / ancho, -1, 1) * -70, z = -Math.min(Math.abs(dx) / ancho, 3) * 60;
    // la perspectiva mira siempre al centro de la pantalla
    libro.style.transform = `translateX(${-dx}px) perspective(1000px) translateX(${dx + entre(s * 2, -1, 1) * hueco}px) translateZ(${z}px) rotateY(${giro}deg)`;
    libro.firstElementChild.style.opacity = entre((lejos - 0.3) / 0.5, 0, 1); // lomo
    el.style.zIndex = 1000 - Math.round(lejos * 10);
  });
  if (leyendaDe !== cerca) {
    leyendaDe = cerca;
    ley.children[0].textContent = leyendas[cerca][0];
    ley.children[1].textContent = leyendas[cerca][1];
  }
  // una sola leyenda: viaja con el libro, se apaga a medio camino y vuelve con el siguiente
  ley.style.left = primero + cerca * paso + entre(sCerca * 2, -1, 1) * hueco + "px";
  ley.style.top = arriba + alto + 26 + "px";
  ley.style.opacity = entre(1 - (Math.abs(sCerca) - 0.08) / 0.32, 0, 1);
}
function pedirGiro() {
  if (!giroPedido) giroPedido = requestAnimationFrame(() => { giroPedido = 0; girarEstante(); });
}
$("#lista").addEventListener("scroll", pedirGiro, { passive: true });
// Ordenador: al mover el cursor de izquierda a derecha, la estantería se desliza hasta ese punto
const cursorEstante = { objetivo: null, anim: 0, pos: 0 };
function moverHaciaObjetivo() {
  const l = $("#lista"), els = l.querySelectorAll(".item");
  if (cursorEstante.objetivo == null || !l.classList.contains("estante") || !els.length) { cursorEstante.anim = 0; return; }
  // siempre acaba con un libro justo en el centro
  const paso = pasoEstante(els), origen = els[0].offsetLeft + els[0].offsetWidth / 2 - l.clientWidth / 2;
  const meta = origen + entre(Math.round((cursorEstante.objetivo - origen) / paso), 0, els.length - 1) * paso;
  if (Math.abs(l.scrollLeft - cursorEstante.pos) > 2) cursorEstante.pos = l.scrollLeft;
  const falta = meta - cursorEstante.pos;
  if (Math.abs(falta) < 0.5) { l.scrollLeft = cursorEstante.pos = meta; cursorEstante.anim = 0; return; }
  cursorEstante.pos += falta * 0.12; // se acerca con suavidad
  l.scrollLeft = cursorEstante.pos;
  cursorEstante.anim = requestAnimationFrame(moverHaciaObjetivo);
}
// con el dedo manda el imán del navegador, no el cursor
$("#lista").addEventListener("touchstart", (e) => {
  cancelAnimationFrame(cursorEstante.anim);
  cursorEstante.anim = 0; cursorEstante.objetivo = null;
  e.currentTarget.classList.remove("con-raton");
}, { passive: true });
$("#lista").addEventListener("pointermove", (e) => {
  const l = e.currentTarget;
  if (e.pointerType !== "mouse" || !l.classList.contains("estante")) return;
  const r = l.getBoundingClientRect();
  const margen = Math.min(120, r.width * 0.12);
  const f = Math.max(0, Math.min(1, (e.clientX - r.left - margen) / (r.width - 2 * margen)));
  cursorEstante.objetivo = f * (l.scrollWidth - l.clientWidth);
  l.classList.add("con-raton");
  if (!cursorEstante.anim) cursorEstante.anim = requestAnimationFrame(moverHaciaObjetivo);
});
$("#lista").addEventListener("wheel", (e) => {
  const l = e.currentTarget;
  if (!l.classList.contains("estante") || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  cursorEstante.objetivo = Math.max(0, Math.min(l.scrollWidth - l.clientWidth, (cursorEstante.objetivo ?? l.scrollLeft) + e.deltaY));
  l.classList.add("con-raton");
  if (!cursorEstante.anim) cursorEstante.anim = requestAnimationFrame(moverHaciaObjetivo);
}, { passive: false });
window.addEventListener("resize", pedirGiro);
const ICONO_ESTANTE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v16M8.5 4v16M13 6l4 14M3 20h18"/></svg>';
const ICONO_ANILLO = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="12" rx="9" ry="4.5"/><path d="M7 9.2v5.6M12 7.5v9M17 9.2v5.6"/></svg>';
function pintarBotonVista() {
  const b = $("#btn-vista"), especial = estado.col === "discos" ? "anillo" : "estante";
  const enGrid = estado.vista !== especial;
  // el icono enseña la vista a la que vas a pasar
  b.innerHTML = enGrid ? (especial === "anillo" ? ICONO_ANILLO : ICONO_ESTANTE) : ICONO_GRID;
  b.setAttribute("aria-label", enGrid ? (especial === "anillo" ? "Ver como anillo 3D" : "Ver como estantería") : "Ver como cuadrícula");
}
const ICONO_GRID = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
$("#btn-vista").onclick = () => {
  const especial = estado.col === "discos" ? "anillo" : "estante";
  estado.vista = estado.vista === especial ? "grid" : especial;
  localStorage.setItem("bib-vista-" + estado.col, estado.vista);
  const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // cambio suave: la vista vieja se funde en la nueva (si el navegador lo permite)
  if (document.startViewTransition && !quieto) document.startViewTransition(pintar);
  else pintar();
  if (!quieto) {
    const b = $("#btn-vista");
    b.classList.remove("girando"); void b.offsetWidth; b.classList.add("girando");
  }
};
function prepararVistas() {
  const especial = estado.col === "discos" ? "anillo" : "estante";
  estado.vista = localStorage.getItem("bib-vista-" + estado.col) || (estado.col === "discos" ? "anillo" : "grid");
  const b2 = document.querySelectorAll(".vista")[1];
  b2.dataset.vista = especial;
  b2.innerHTML = especial === "anillo" ? ICONO_ANILLO : ICONO_ESTANTE;
  b2.setAttribute("aria-label", especial === "anillo" ? "Anillo 3D" : "Estantería");
  document.querySelectorAll(".vista").forEach((x) => x.classList.toggle("active", x.dataset.vista === estado.vista));
}
document.querySelectorAll(".vista").forEach((b) => {
  b.onclick = () => {
    estado.vista = b.dataset.vista;
    localStorage.setItem("bib-vista-" + estado.col, estado.vista);
    document.querySelectorAll(".vista").forEach((x) => x.classList.toggle("active", x === b));
    pintar();
  };
});
prepararVistas();
function modoEdicion() {
  const puede = !!cfg.token;
  $("#btn-anadir").hidden = !puede;
  $("#btn-guardar").hidden = !puede;
}
modoEdicion();

(async () => {
  await Promise.all(Object.keys(COLECCIONES).map(cargar));
  for (const col of Object.keys(COLECCIONES)) {
    const p = localStorage.getItem("bib-pendiente-" + col);
    if (!p) continue;
    try {
      const crudo = JSON.parse(p);
      const remoto = estado.datos[col];
      let junto;
      if (Array.isArray(crudo)) {
        // formato antiguo: solo se rescatan los añadidos que no llegaron a subir, nunca se tapa lo de GitHub
        const hay = new Set(remoto.map((x) => x.id));
        junto = [...remoto, ...limpiar(col, crudo).filter((x) => !hay.has(x.id))];
      } else junto = fusionar(limpiar(col, crudo.base || []), limpiar(col, crudo.datos), remoto);
      if (JSON.stringify(junto) === JSON.stringify(remoto)) localStorage.removeItem("bib-pendiente-" + col);
      else estado.datos[col] = junto; // la base sigue siendo lo de GitHub: al subir solo va la diferencia
    } catch { localStorage.removeItem("bib-pendiente-" + col); }
  }
  subirPendientes();
  prepararFiltros();
  pintar();
  completarPortadas().finally(completarInfo);
})();

// Busca portada para los que no tienen (o cuya imagen no carga) y la guarda
// Rellena en segundo plano canciones/créditos y argumentos que falten, poco a poco, y los guarda
async function completarInfo() {
  if (!cfg.token) return;
  const hoy = new Date().toISOString().slice(0, 10), haceUnMes = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  for (const col of ["discos", "libros"]) {
    const faltan = estado.datos[col].filter((x) => !x.info && !x.deseo && !(x.infoBuscada && x.infoBuscada > haceUnMes));
    let hechos = 0;
    for (const x of faltan) {
      const html = await (col === "libros" ? infoLibro(x) : infoDisco(x)).catch(() => null);
      if (html === null) continue;                 // fallo de red: se reintentará otro día
      const v = vivo(col, x);
      if (!v || v.info) continue;
      if (html) { v.info = html; delete v.infoBuscada; } else v.infoBuscada = hoy;  // no hay: no insistir en un mes
      if (++hechos % 6 === 0) await persistir(`Guardar información (${hechos})`, col, true);
      await new Promise((ok) => setTimeout(ok, col === "discos" ? 1100 : 300)); // sin saturar las bases de datos
    }
    if (hechos % 6) await persistir(`Guardar información (${hechos})`, col, true);
  }
}

async function completarPortadas() {
  if (!cfg.token) return; // solo quien puede editar
  for (const col of Object.keys(COLECCIONES)) {
    let cambios = 0;
    for (const x of estado.datos[col]) {
      if (x.portada?.startsWith("portadas/")) continue;
      if (x.portada && (await copiarPortada(x, col) || await existeImagen(x.portada))) continue;
      const url = col === "libros"
        ? await buscarPortadaLibro({ ...x, portada: "" })
        : await buscarPortadaDisco({ ...x, portada: "" });
      const v = vivo(col, x);
      if (url && v && v.portada === x.portada) { v.portada = url; cambios++; }
    }
    if (cambios) {
      pintar();
      await persistir(`Portadas encontradas (${cambios})`, col);
    }
  }
}

if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
