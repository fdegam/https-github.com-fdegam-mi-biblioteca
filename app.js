// Mi biblioteca: libros y discos guardados en data/*.json dentro del repositorio.
const $ = (s) => document.querySelector(s);

const COLECCIONES = {
  libros: {
    archivo: "data/libros.json",
    nombre: "libro",
    etiquetaCodigo: "ISBN (escríbelo o escanéalo)",
    extra: { campo: "estado", todos: "Cualquier estado", opciones: ["Pendiente", "Leyendo", "Leído"] },
    campos: [
      ["titulo", "Título", "ancho"],
      ["autor", "Autor", "ancho"],
      ["editorial", "Editorial"],
      ["anio", "Año"],
      ["isbn", "ISBN"],
      ["paginas", "Páginas"],
      ["genero", "Género"],
      ["estado", "Estado", "", ["Pendiente", "Leyendo", "Leído"]],
      ["ubicacion", "Ubicación (estantería, habitación…)", "ancho"],
      ["portada", "Enlace a la portada", "ancho"],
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
      ["anio", "Año"],
      ["sello", "Sello"],
      ["formato", "Formato", "", ["Vinilo", "CD", "Casete", "Single", "Otro"]],
      ["genero", "Género"],
      ["codigo", "Código de barras"],
      ["ubicacion", "Ubicación"],
      ["portada", "Enlace a la portada", "ancho"],
      ["notas", "Notas", "ancho", "textarea"],
    ],
    autor: (x) => x.artista,
  },
};

const estado = { vista: localStorage.getItem("bib-vista") || "grid", col: "libros", datos: { libros: [], discos: [] }, sha: {}, editando: null };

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
async function cargar(col) {
  const r = await fetch(COLECCIONES[col].archivo + "?t=" + Date.now());
  estado.datos[col] = r.ok ? await r.json() : [];
}

function b64(texto) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(texto)));
}

async function guardarEnGitHub(col, mensaje) {
  const { archivo } = COLECCIONES[col];
  const url = `https://api.github.com/repos/${cfg.repo}/contents/${archivo}`;
  const cab = { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json" };
  const actual = await fetch(url + "?t=" + Date.now(), { headers: cab });
  if (actual.ok) estado.sha[col] = (await actual.json()).sha;
  const cuerpo = {
    message: mensaje,
    content: b64(JSON.stringify(estado.datos[col], null, 2) + "\n"),
    sha: estado.sha[col],
  };
  const r = await fetch(url, { method: "PUT", headers: cab, body: JSON.stringify(cuerpo) });
  if (!r.ok) throw new Error((await r.json()).message || r.status);
  estado.sha[col] = (await r.json()).content.sha;
}

async function persistir(mensaje) {
  if (!cfg.token || !cfg.repo) {
    avisar("Guardado solo en esta pantalla. Añade un token en ⚙️ Ajustes para guardarlo en GitHub.");
    return;
  }
  try {
    await guardarEnGitHub(estado.col, mensaje);
    avisar("Guardado en GitHub ✓ (la web pública se actualiza en un minuto)");
  } catch (e) {
    avisar("No se pudo guardar en GitHub: " + e.message);
  }
}

// ---------- Pintar la lista ----------
function texto(x) {
  return Object.values(x).join(" ").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function pintar() {
  const def = COLECCIONES[estado.col];
  const q = $("#buscar").value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
  const gen = $("#filtro-genero").value;
  const ext = $("#filtro-extra").value;
  const orden = $("#orden").value;

  let items = estado.datos[estado.col].filter((x) =>
    (!q || texto(x).includes(q)) && (!gen || x.genero === gen) && (!ext || x[def.extra.campo] === ext));

  const clave = { titulo: (x) => x.titulo, autor: def.autor, anio: (x) => x.anio, anadido: (x) => x.anadido }[orden];
  items.sort((a, b) => String(clave(a) || "").localeCompare(String(clave(b) || ""), "es", { numeric: true }));
  if (orden === "anadido") items.reverse();

  const lista = $("#lista");
  lista.className = (estado.vista === "estante" ? "estante " : "grid ") + estado.col;
  lista.innerHTML = "";
  for (const x of items) {
    const b = document.createElement("button");
    b.className = "item";
    const img = x.portada
      ? `<img class="portada" loading="lazy" src="${esc(x.portada)}" alt="" onerror="this.outerHTML='<div class=portada>${esc(x.titulo).replace(/'/g, "")}</div>'">`
      : `<div class="portada">${esc(x.titulo)}</div>`;
    const extra = esc(x[def.extra.campo] || "");
    b.innerHTML = estado.vista === "estante"
      ? `<span class="lomo"><b>${esc(x.titulo)}</b> ${esc(def.autor(x) || "")}</span>${img}`
      : `<div class="cab"><span>${esc(x.titulo)}</span><span>${esc(x.anio || "")}</span></div>
         <div class="marco">${img}</div>
         <div class="pie"><span>${esc(def.autor(x) || "")}</span><b>${extra}</b></div>`;
    b.onclick = () => abrirFicha(x);
    lista.append(b);
  }
  if (estado.vista === "estante") requestAnimationFrame(girarEstante);
  $("#vacio").hidden = items.length > 0;
  for (const c of Object.keys(COLECCIONES)) $("#n-" + c).textContent = estado.datos[c].length;
}

function prepararFiltros() {
  const def = COLECCIONES[estado.col];
  const generos = [...new Set(estado.datos[estado.col].map((x) => x.genero).filter(Boolean))].sort();
  $("#filtro-genero").innerHTML = `<option value="">Todos los géneros</option>` +
    generos.map((g) => `<option>${esc(g)}</option>`).join("");
  $("#filtro-extra").innerHTML = `<option value="">${def.extra.todos}</option>` +
    def.extra.opciones.map((o) => `<option>${o}</option>`).join("");
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

// ---------- Ficha (añadir / editar) ----------
function abrirFicha(item) {
  const def = COLECCIONES[estado.col];
  estado.editando = item || null;
  $("#ficha-titulo").textContent = item ? "Editar " + def.nombre : "Añadir " + def.nombre;
  $("#lbl-codigo").textContent = def.etiquetaCodigo;
  $("#codigo").value = "";
  $("#codigo").inputMode = estado.col === "libros" ? "numeric" : "text";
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
    return `<label class="${cls}">${etq}${control}</label>`;
  }).join("");
  $("#campos").querySelectorAll("input,select,textarea").forEach((el) => (el.disabled = !editor));
  $("#dlg-ficha").showModal();
  if (!item) $("#codigo").focus();
}

function rellenar(datos) {
  for (const [k, v] of Object.entries(datos)) {
    const el = $(`#campos [name="${k}"]`);
    if (el && v) el.value = v;
  }
}

$("#form-ficha").onsubmit = async (e) => {
  e.preventDefault();
  detenerCamara();
  const datos = Object.fromEntries(new FormData($("#campos").closest("form")));
  delete datos[""];
  const item = {};
  for (const [k] of COLECCIONES[estado.col].campos) item[k] = (datos[k] ?? "").trim();
  if (!item.titulo) { avisar("Falta el título"); return; }
  const lista = estado.datos[estado.col];
  if (estado.editando) {
    Object.assign(estado.editando, item);
  } else {
    item.id = (estado.col === "libros" ? "l-" : "d-") + Date.now().toString(36);
    item.anadido = new Date().toISOString().slice(0, 10);
    lista.push(item);
  }
  $("#dlg-ficha").close();
  prepararFiltros();
  pintar();
  await persistir(`${estado.editando ? "Editar" : "Añadir"} ${COLECCIONES[estado.col].nombre}: ${item.titulo}`);
};

$("#btn-borrar").onclick = async () => {
  const x = estado.editando;
  if (!x || !confirm(`¿Borrar «${x.titulo}»?`)) return;
  estado.datos[estado.col] = estado.datos[estado.col].filter((y) => y !== x);
  $("#dlg-ficha").close();
  prepararFiltros();
  pintar();
  await persistir(`Borrar ${COLECCIONES[estado.col].nombre}: ${x.titulo}`);
};

$("#btn-cancelar").onclick = () => { detenerCamara(); $("#dlg-ficha").close(); };

// ---------- Búsqueda automática de datos ----------
async function buscarLibro(isbn) {
  isbn = isbn.replace(/[^0-9Xx]/g, "");
  // 1) Google Books (muy bueno con libros en español)
  try {
    const r = await (await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`)).json();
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
  return { isbn };
}

async function buscarITunes(limpio) {
  const esCodigo = /^\d{8,14}$/.test(limpio);
  const url = esCodigo
    ? `https://itunes.apple.com/lookup?upc=${limpio}&entity=album&country=es`
    : `https://itunes.apple.com/search?term=${encodeURIComponent(limpio)}&entity=album&limit=8&country=es`;
  const r = await (await fetch(url)).json();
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
  const mb = await buscarMusicBrainz(limpio).catch(() => []);
  if (mb.length) return mb;
  return buscarITunes(limpio).catch(() => []);
}

async function buscarMusicBrainz(limpio) {
  const q = /^\d{8,14}$/.test(limpio)
    ? `barcode:${limpio}` + (limpio.length === 13 && limpio[0] === "0" ? ` OR barcode:${limpio.slice(1)}` : "")
    : limpio;
  const r = await (await fetch(`https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(q)}&fmt=json&limit=8`)).json();
  return (r.releases || []).map((x) => ({
    titulo: x.title,
    artista: (x["artist-credit"] || []).map((a) => a.name + (a.joinphrase || "")).join(""),
    anio: (x.date || "").slice(0, 4),
    sello: x["label-info"]?.[0]?.label?.name || "",
    codigo: x.barcode || "",
    formato: formatoMB(x.media?.[0]?.format),
    portada: `https://coverartarchive.org/release/${x.id}/front-250`,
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
      rellenar(d);
      if (d.titulo) msg.textContent = `Encontrado: ${d.titulo}. Revisa los datos y pulsa Guardar.`;
      else msg.innerHTML = `Este libro aún no está en las bases de datos gratuitas (pasa con libros muy recientes).
        Rellena título y autor a mano. <a href="https://www.google.com/search?q=isbn+${encodeURIComponent(limpio)}" target="_blank" rel="noopener">Buscar el ISBN en Google</a>`;
    } else {
      const res = await buscarDiscos(v);
      if (!res.length) { msg.textContent = "No lo he encontrado. Prueba con «artista álbum» o rellénalo a mano."; return; }
      msg.textContent = "Elige la edición que tienes:";
      $("#resultados").innerHTML = "";
      for (const d of res) {
        const b = document.createElement("button");
        b.type = "button";
        b.innerHTML = `<img src="${esc(d.portada)}" onerror="this.style.visibility='hidden'" alt=""><span><b>${esc(d.titulo)}</b> — ${esc(d.artista)}<br><small>${[d.anio, d.formato, d.sello, d.pais].filter(Boolean).map(esc).join(" · ")}</small></span>`;
        b.onclick = () => { rellenar(d); $("#resultados").innerHTML = ""; msg.textContent = "Revisa los datos y pulsa Guardar."; };
        $("#resultados").append(b);
      }
    }
  } catch (e) {
    msg.textContent = "Error al buscar. Comprueba la conexión o rellena a mano.";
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

function codigoLeido(valor) {
  detenerCamara();
  $("#codigo").value = valor;
  $("#estado-busqueda").textContent = "Código leído: " + valor;
  if (navigator.vibrate) navigator.vibrate(80);
  buscar();
}

let flujo = null;
async function escanear() {
  if (flujo) { detenerCamara(); return; }
  const msg = $("#estado-busqueda");
  const det = await obtenerDetector();
  const video = $("#camara");
  flujo = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  });
  video.srcObject = flujo;
  video.muted = true;
  video.setAttribute("playsinline", "");
  video.hidden = false;
  await video.play();
  $("#btn-escanear").textContent = "✕";
  msg.textContent = "Apunta al código de barras, que se vea entero y nítido. Si no lo lee, usa «Hacer foto».";
  const bucle = async () => {
    if (!flujo) return;
    if (video.readyState >= 2) {
      const codigos = await det.detect(video).catch(() => []);
      if (codigos.length && flujo) return codigoLeido(codigos[0].rawValue);
    }
    setTimeout(bucle, 200);
  };
  bucle();
}
function detenerCamara() {
  flujo?.getTracks().forEach((t) => t.stop());
  flujo = null;
  $("#camara").hidden = true;
  $("#btn-escanear").textContent = "📷";
}
$("#btn-escanear").onclick = () => escanear().catch((e) => {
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
    if (codigos.length) codigoLeido(codigos[0].rawValue);
    else msg.textContent = "No encuentro el código en la foto. Hazla más cerca y recta, o escribe el número.";
  } catch (err) {
    msg.textContent = "No se pudo leer la foto. Escribe el número que hay bajo el código.";
  }
};

// ---------- Ajustes ----------
$("#btn-ajustes").onclick = () => {
  $("#cfg-repo").value = cfg.repo;
  $("#cfg-token").value = cfg.token;
  $("#dlg-ajustes").showModal();
};
$("#form-ajustes").onsubmit = (e) => {
  if (e.submitter?.value !== "ok") return;
  localStorage.setItem("bib-repo", $("#cfg-repo").value.trim());
  localStorage.setItem("bib-token", $("#cfg-token").value.trim());
  modoEdicion();
  avisar("Ajustes guardados");
};
$("#btn-descargar").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(estado.datos[estado.col], null, 2)], { type: "application/json" }));
  a.download = estado.col + ".json";
  a.click();
};

// ---------- Varios ----------
let tAviso;
function avisar(t) {
  const el = $("#aviso");
  el.textContent = t;
  el.hidden = false;
  clearTimeout(tAviso);
  tAviso = setTimeout(() => (el.hidden = true), 4500);
}

document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
  estado.col = t.dataset.col;
  $("#buscar").value = "";
  prepararFiltros();
  pintar();
}));
["#buscar", "#filtro-genero", "#filtro-extra", "#orden"].forEach((s) => $(s).addEventListener("input", pintar));
$("#btn-anadir").onclick = () => abrirFicha(null);

// ---------- Vista estantería 3D ----------
function girarEstante() {
  const lista = $("#lista");
  if (!lista.classList.contains("estante")) return;
  const centro = lista.scrollLeft + lista.clientWidth / 2;
  for (const el of lista.children) {
    const d = (el.offsetLeft + el.offsetWidth / 2 - centro) / el.offsetWidth;
    const giro = Math.max(-1, Math.min(1, d)) * -70;
    const z = -Math.min(Math.abs(d), 3) * 60;
    el.style.transform = `translateZ(${z}px) rotateY(${giro}deg)`;
    el.style.zIndex = 100 - Math.round(Math.abs(d) * 10);
    el.classList.toggle("frente", Math.abs(d) < 0.5);
  }
}
$("#lista").addEventListener("scroll", () => requestAnimationFrame(girarEstante), { passive: true });
window.addEventListener("resize", girarEstante);
document.querySelectorAll(".vista").forEach((b) => {
  b.classList.toggle("active", b.dataset.vista === estado.vista);
  b.onclick = () => {
    estado.vista = b.dataset.vista;
    localStorage.setItem("bib-vista", estado.vista);
    document.querySelectorAll(".vista").forEach((x) => x.classList.toggle("active", x === b));
    pintar();
  };
});
function modoEdicion() {
  const puede = !!cfg.token;
  $("#btn-anadir").hidden = !puede;
  $("#btn-guardar").hidden = !puede;
}
modoEdicion();

(async () => {
  await Promise.all(Object.keys(COLECCIONES).map(cargar));
  prepararFiltros();
  pintar();
})();
