// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — Pruebas Eléctricas · Shell / Controlador
// ──────────────────────────────────────────────────────────────
// Entrypoint de la página pages/pruebas-electricas.html. Orquesta:
//   · data layer en vivo (onSnapshot)
//   · componentes UI (semáforo, tablas, gráficas)
//   · ficha de identidad y KPIs del parque
//   · modal de carga de informe (serie → PDF → confirmar)
//
// NO contiene reglas de negocio: la calificación normativa vive en
// el dominio (pruebas_electricas_semaforo.js) y la presentación en
// los componentes de assets/js/ui/pruebas/. Aquí solo se conecta el
// flujo de datos con el DOM.
//
// Interfaz en tiempo real · solo datos reales: TODO lo que se ve
// (matriz, tablas, historial y las 6 gráficas) se deriva de informes
// reales. La unidad 173523-15510 trae 3 informes BASE históricos
// (curados en pruebas_electricas_seed.js, valores tal cual el tablero
// de referencia) que se inyectan como punto de partida de la
// tendencia; los informes que el usuario suba al MISMO número de serie
// se anexan en vivo encima del seed. Los informes base son de solo
// lectura (PDF descargable, no eliminables). No hay datos inventados.
// ══════════════════════════════════════════════════════════════

import {
  isReady,
  suscribirUnidades, suscribirInformes,
  guardarUnidad, crearInforme, subirPDF, eliminarInforme, eliminarUnidad, actualizarInforme,
  extraerConIA, guardarBloques, cargarBloques, narrarTendencia,
  listarInformes, eliminarPDF
} from './data/pruebas_electricas.js';
import {
  sanitizarInforme, validarInforme, confirmarSerie, detectarAno, CRITERIOS_NORMA,
  minNetaGohm, normalizarSerie
} from './domain/pruebas_electricas_schema.js';
import { extraerMediciones, medicionesDelLector } from './domain/pruebas_electricas_extraccion.js';
import {
  cargarPdfJs, PDFJS_CMAP_URL, PDFJS_FONTS_URL, PDFJS_OPCIONES_SEGURAS
} from './pdfjs-loader.js';
import { conCriterios } from './domain/pruebas_electricas_criterios.js';
import { evaluarMultiNorma, segmentarPorCuerpo, CUERPOS, ORDEN_CUERPOS, esEquipoNuevo, pruebasEditadas, pruebaCorregida, filasCorregidas, corregidoSinMarca, metricaPrueba, leidoSinConfirmar, deltaResistencia } from './domain/pruebas_electricas_multinorma.js';
import {
  derivarBushing, bloquesMultiAno, ordenInforme, ordenarInformes, informeVigente, informesVigentes, informesSinDia, anoNoCuadra, mismaJornada, configInforme,
  etiquetaFecha, familiaMA, excluidaDelOverlay
} from './domain/pruebas_electricas_bloques.js';
import { completarInforme, conAno, unirTand } from './domain/pruebas_electricas_medicion.js';
import { familiaPrueba, tensionesKv, devanadoDe, noSonDeHoy } from './domain/pruebas_electricas_rotulos.js';
import { renderMatriz, estadoVigente, maloSinRepetir, estadoInforme, lineaTiempoInformes, calificarPrueba, UNIDAD_LEIDO } from './ui/pruebas/semaforo.js';
import { ESTADOS, UMBRALES } from './domain/pruebas_electricas_semaforo.js';
import { celdaCuerpoHtml, criteriosPorNormaHtml } from './ui/pruebas/normas-html.js';
import { renderInformes } from './ui/pruebas/tabla-pruebas.js';
import { mountBloques, svgBloque } from './ui/pruebas/grafico-generico.js';
import { montarPanelTand } from './ui/pruebas/tand-panel.js';
import { montarPanelExcitacion } from './ui/pruebas/excitacion-panel.js';
import { montarPanelPrueba } from './ui/pruebas/tablas-pruebas-panel.js';
import { confirmarUpsert } from './ui/pruebas/modal-upsert.js';
import { resumenTendenciaParaIA, analisisTendencia, anotarCambios } from './domain/pruebas_electricas_tendencia.js';
import { tiempo, planDeAccion, evolucionSecciones, completarTodos, filaParque, ordenParque } from './domain/pruebas_electricas_vista.js';
import { rangoDe, tarjetaHtml, cronologiaHtml, planHtml, seccionesHtml, parqueHtml, umbralesHtml } from './ui/pruebas/tendencia-vista.js';

/* ─── Estado de la vista ──────────────────────────────────────── */
const state = {
  unidades: [],
  unidadActiva: null,
  informes: [],
  unsubInformes: null,
  filtroBiblioteca: '',
  // Cache de bloques por informeId (carga perezosa desde Storage, ADR-006):
  // onSnapshot re-renderiza en cada cambio; el cache evita refetch del JSON.
  bloquesCache: new Map(),
  // Informes cuyo detalle no se pudo leer (sin red): no es lo mismo que «no tiene detalle».
  sinLeer: new Set(),
  // Cache de narrativa de tendencia (F3) por clave unidad+nº de informes:
  // on-demand, no se re-pide a la IA mientras la unidad no cambie de informes.
  narrativaCache: new Map(),
  // Unidades cuya narrativa se está pidiendo ahora mismo (una llamada por unidad).
  narrativaEnCurso: new Set()
};

const $ = (id) => document.getElementById(id);

// Normaliza texto para búsqueda: minúsculas + sin acentos (NFD).
const norm = (s) => String(s == null ? '' : s)
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Los criterios de cada bloque (fórmula, límites, norma) los adjunta el dominio:
// `conCriterios` (pruebas_electricas_criterios.js). Aquí no se escribe ninguno.

// Tensiones de placa (kV, de mayor a menor) de la unidad activa. NETA fija el mínimo de
// aislamiento por la tensión de CADA devanado (Tabla 100.5), así que hacen falta todas.
function kvsUnidadActiva() {
  const u = state.unidadActiva || {};
  return tensionesKv(u.tensiones || (u.identidad && u.identidad.tensiones));
}
// Tensiones de UN informe: prioriza la placa CONGELADA del informe (config móvil: cada
// despliegue su tensión); cae a la de la unidad activa.
function kvsDeInforme(inf) {
  const kvs = tensionesKv(inf && inf.identidad && inf.identidad.tensiones);
  return kvs.length ? kvs : kvsUnidadActiva();
}
// Año de fabricación de la ficha: dice si un ensayo es la recepción de un equipo nuevo
// cuando el informe no trae su placa.
const anoUnidadActiva = () => {
  const u = state.unidadActiva || {};
  return u.ano_fabricacion ?? (u.identidad && u.identidad.ano_fabricacion) ?? null;
};
// Lo que la calificación necesita de la placa: el mínimo de la clase, las tensiones y el año.
const opcionesNorma = (kvs) => ({ minNeta: minNetaGohm(kvs[0]), kvs, anoUnidad: anoUnidadActiva() });
// Lo mismo para la tendencia: cada informe se lee con su placa y, si no la trae, con la de la
// unidad, igual que en la tabla.
const baseTendencia = () => ({ kvs: kvsUnidadActiva(), anoUnidad: anoUnidadActiva() });
// Los bloques de un informe con su criterio: su placa y si es la recepción de un equipo nuevo.
const criteriosDe = (data, inf) => conCriterios(data, kvsDeInforme(inf), {
  equipoNuevo: esEquipoNuevo(inf, anoUnidadActiva()), ano: (inf && inf.ano) ?? null,
  cambios: (inf && inf.medido && inf.medido.reactancia && inf.medido.reactancia.cambios) || null
});

/* ─── Seed: unidad + 3 informes base (datos reales históricos) ─── */
// La capa de datos emite [] cuando Firebase no está activo ("solo datos
// reales"). Los 3 informes base SON datos reales, así que se inyectan
// como punto de partida de la tendencia tanto offline como con backend.
// El merge respeta lo que venga en vivo: una unidad/informe en Firestore
// con la misma serie/año pisa al seed (el usuario corrigió o reemplazó).

// El libro demo (seed 173523-15510) se RETIRÓ del parque (2026-06-06, a pedido
// del director): el tablero muestra SOLO unidades reales cargadas. Los exports
// del seed se conservan como fixtures de tests; aquí ya no se inyectan.
function mergeUnidades(live) {
  return (live || []).slice();
}

// Cada informe en vivo es un documento Firestore con id propio y se conserva
// (subir 6 PDFs guarda 6 informes, aunque compartan año o no traigan año).
function mergeInformes(unidadId, live) {
  void unidadId;
  return ordenarInformes(live);
}

// Ya no hay libros base de solo lectura → todos los libros reales son borrables.
const SERIES_SEED = new Set();
function esSeedSerie(serie) { return SERIES_SEED.has(String(serie)); }

/* ─── KPIs y ficha de identidad ───────────────────────────────── */

const ID_FILAS = [
  ['Fabricante',   'fabricante'],
  ['N° serie',     'serie'],
  ['Año',          'ano_fabricacion'],
  ['Potencia',     'potencia'],
  ['Tensiones',    'tensiones'],
  ['Grupo',        'grupo_conexion'],
  ['Refrigeración','refrigeracion'],
  ['Frecuencia',   'frecuencia'],
  ['Cliente',      'cliente'],
  ['Ubicación',    'ubicacion']
];

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderIdentidad(u) {
  const cont = $('idgrid');
  if (!cont) return;
  if (!u) { cont.innerHTML = '<p class="muted small">Sin unidad seleccionada.</p>'; return; }
  cont.innerHTML = ID_FILAS.map(([k, key]) => {
    const v = u[key];
    return `<div class="idcell"><div class="k">${esc(k)}</div>` +
      `<div class="v">${v == null || v === '' ? '—' : esc(v)}</div></div>`;
  }).join('');
}

// Separa un grupo vectorial ("YNyn0yn0" → ["YN","yn0","yn0"]) en la conexión
// de cada devanado: AT (mayúsculas iniciales) + los devanados de BT (grupos
// minúscula+dígito). Best-effort: si no parsea, deja el string completo.
function parseGrupo(g) {
  const s = String(g || '').trim();
  if (!s) return [];
  const m = s.match(/^([A-Z]+\d*)(.*)$/);
  if (!m) return [s];
  return [m[1], ...((m[2].match(/[a-z]+\d*/g)) || [])];
}

// Tabla de nomenclatura derivada de la unidad (tensiones + grupo de conexión),
// en vez de valores fijos que no siempre matchean el transformador.
function renderNomenclatura(u) {
  const tb = $('nomencl-body');
  if (!tb) return;
  const tens = String((u && u.tensiones) || '').split('/').map((x) => x.replace(/kv/i, '').trim()).filter(Boolean);
  const grupos = parseGrupo(u && u.grupo_conexion);
  const DEV = [['AT', 'H'], ['MT', 'X'], ['BT', 'Y']];
  tb.innerHTML = DEV.map(([dev, t], i) => {
    const tension = tens[i] ? `${tens[i]} kV` : '—';
    const conx = grupos[i] || '—';
    const tieneN = /n/i.test(conx);
    const ph = (n) => `<span class="ph ${n === 0 ? 'pn' : ['pa', 'pb', 'pc'][n - 1]}">${t}${n}</span>`;
    return `<tr><td>${esc(dev)}</td><td>${esc(tension)}</td><td>${esc(conx)}</td>` +
      `<td>${ph(1)}</td><td>${ph(2)}</td><td>${ph(3)}</td>` +
      `<td>${tieneN ? ph(0) : '<span class="muted2">—</span>'}</td></tr>`;
  }).join('');
}

// Paleta de lomos para los libros de la biblioteca. El color se asigna de
// forma determinista por hash de la serie: misma serie → mismo lomo siempre,
// sin inventar ningún dato (es puramente presentacional).
const SPINES = [
  ['#16365c', '#0f2741'], ['#0f8a99', '#0a5b66'], ['#7a3b2e', '#52271d'],
  ['#3d5a3a', '#273a25'], ['#5a3d6e', '#3a2748'], ['#8a6d1f', '#5c4814'],
  ['#1e4e79', '#143553'], ['#2e6b5e', '#1d453c']
];

function spineFor(serie) {
  const s = String(serie || '');
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return SPINES[h % SPINES.length];
}

// Filtra las unidades de la biblioteca por el texto buscado (serie,
// fabricante, ubicación, cliente o subestación · sin acentos).
function filtrarUnidades(unidades) {
  const q = norm(state.filtroBiblioteca).trim();
  if (!q) return unidades || [];
  return (unidades || []).filter((u) => {
    const blob = norm([u.serie, u.id, u.fabricante, u.ubicacion, u.cliente, u.subestacion]
      .filter(Boolean).join(' '));
    return blob.includes(q);
  });
}

// Renderiza la biblioteca: cada unidad es un libro cuyo lomo muestra el
// número de serie. Al abrirlo (clic) se ilustra su histórico de informes.
function renderParqueGrid(unidades) {
  const grid = $('parque-grid');
  if (!grid) return;
  const filtradas = filtrarUnidades(unidades);
  const sinResultados = state.filtroBiblioteca.trim() && filtradas.length === 0;
  const aviso = sinResultados
    ? `<p class="pe-lib-empty">Ningún libro coincide con “${esc(state.filtroBiblioteca.trim())}”.</p>`
    : '';
  // Un libro es eliminable si NO es base (seed), hay backend y el usuario
  // es admin (las rules de Firestore/Storage también lo exigen).
  const puedeBorrar = isReady() && esAdmin();
  const books = filtradas.map((u) => {
    const serie = u.serie || u.id;
    const meta = [u.fabricante, u.potencia].filter(Boolean).join(' · ');
    const [s1, s2] = spineFor(serie);
    const book = `<button type="button" class="pe-book" data-serie="${esc(serie)}" ` +
      `style="--spine:${s1};--spine2:${s2}" ` +
      `title="Abrir histórico de ${esc(serie)}">` +
      `<span class="pe-book-head" aria-hidden="true"></span>` +
      `<span class="pe-book-label"><span class="pe-book-serie">${esc(serie)}</span>` +
      (meta ? `<span class="pe-book-maker">${esc(meta)}</span>` : '') +
      `</span>` +
      `<span class="pe-book-foot" aria-hidden="true"></span></button>`;
    const del = (puedeBorrar && !esSeedSerie(serie))
      ? `<button type="button" class="pe-book-del" data-del="${esc(serie)}" ` +
        `title="Eliminar libro ${esc(serie)}" aria-label="Eliminar libro ${esc(serie)}">×</button>`
      : '';
    return `<div class="pe-book-wrap">${book}${del}</div>`;
  }).join('');
  const addBook = `<button type="button" class="pe-book pe-book-add" ` +
    `onclick="openUpload()" title="Cargar informe de una unidad">` +
    `<span class="pe-addbook-plus" aria-hidden="true">＋</span>` +
    `<span class="pe-addbook-lbl">Cargar informe</span></button>`;
  grid.innerHTML = aviso + books + addBook;
  marcarLibroActivo();
}

// Resalta el libro de la unidad activa (estado .is-open).
function marcarLibroActivo() {
  const grid = $('parque-grid');
  if (!grid) return;
  const act = state.unidadActiva ? (state.unidadActiva.serie || state.unidadActiva.id) : null;
  grid.querySelectorAll('.pe-book[data-serie]').forEach((b) => {
    b.classList.toggle('is-open', !!act && b.getAttribute('data-serie') === act);
  });
}

// Clic en una tarjeta del parque → selecciona esa serie (refleja la serie
// en el campo de búsqueda y dispara el render completo de la unidad).
function onClickParque(ev) {
  // ── Eliminar libro (botón rojo sobre el lomo) ──
  const del = ev.target.closest('[data-del]');
  if (del) {
    ev.preventDefault();
    ev.stopPropagation();
    onEliminarLibro(del.getAttribute('data-del'));
    return;
  }
  const btn = ev.target.closest('[data-serie]');
  if (!btn) return;
  const v = btn.getAttribute('data-serie');
  const u = state.unidades.find((x) => (x.serie || x.id) === v);
  if (!u) return;
  const inp = $('serieInput');
  if (inp) inp.value = v;
  seleccionarUnidad(u);
  // Abrir un libro NO salta al tablero: despliega el hub "Libro abierto" con sus
  // opciones (Ver tablero / Ver tendencia + informes/PDF) para que el usuario
  // decida qué hacer. Se hace visible y se trae a la vista.
  const libro = $('biblioteca-libro');
  if (libro && libro.scrollIntoView) libro.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Elimina un libro completo (unidad + informes + PDF). Admin + backend.
async function onEliminarLibro(serie) {
  if (!serie) return;
  if (esSeedSerie(serie)) return toast('Los libros base son de solo lectura.', 'warn');
  if (!isReady()) return toast('Sin backend: no se puede eliminar.', 'warn');
  if (!esAdmin()) return toast('Solo un administrador puede eliminar libros.', 'warn');
  if (!window.confirm(
    `¿Eliminar el libro ${serie} con TODOS sus informes y PDF?\n` +
    `Esta acción no se puede deshacer.`)) return;
  try {
    await eliminarUnidad(serie);
    toast(`Libro ${serie} eliminado.`);
    // Si era la unidad abierta, limpia la selección (las suscripciones en
    // vivo refrescan la repisa y vacían el tablero).
    const act = state.unidadActiva && (state.unidadActiva.serie || state.unidadActiva.id);
    if (act === serie) {
      state.unidadActiva = null;
      const inp = $('serieInput'); if (inp) inp.value = '';
    }
  } catch (err) {
    console.error('[pruebas-electricas] eliminarUnidad', err);
    toast('No se pudo eliminar el libro.', 'warn');
  }
}

// Cambia de pestaña activando su botón (el motor de tabs delega en module-shell).
function irATab(name) {
  const tab = document.querySelector(`#pruebasTabs [role="tab"][data-tab="${name}"]`);
  if (tab) tab.click();
  const top = document.querySelector('#pruebasTabs');
  if (top && top.scrollIntoView) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function irAlTablero() { irATab('tablero'); }

function refrescarKpisParque() {
  if ($('kpi-unidades')) $('kpi-unidades').textContent = String(state.unidades.length || 0);
  const subs = new Set(state.unidades.map((u) => u.subestacion).filter(Boolean));
  if ($('kpi-subestaciones')) $('kpi-subestaciones').textContent = String(subs.size || 0);
}

/* ─── Render de los informes de la unidad activa ──────────────── */

// Borrar informes es operación admin: las rules exigen isAdmin() y el
// botón solo se muestra con backend activo (los informes del seed son
// de solo lectura y no tienen doc real que eliminar).
function esAdmin() {
  const s = window.__sgmSession;
  return !!(s && (s.role === 'admin' || (s.profile && s.profile.rol === 'admin')));
}

// Tendencia temporal (pestaña "Tendencia", 99 §305): el diagnóstico en una mirada, los ensayos
// en su fecha real, el plan de acción, una tarjeta por prueba (curva, umbral, calificación por
// norma y acción) y la tangente δ por sección. Determinista (campos canónicos, no IA).
function renderTendenciaUI(informes) {
  const cont = $('tendencia-cont');
  if (!cont) return;
  const docs = (informes || []).filter(Boolean), titulo = $('tendencia-serie');
  if (titulo) titulo.textContent = state.unidadActiva ? [state.unidadActiva.serie || state.unidadActiva.id, state.unidadActiva.subestacion].filter(Boolean).join(' · ') : '';
  if (!docs.length) {
    cont.innerHTML = '<p class="muted small">Selecciona un transformador en la tabla de arriba para ver su tendencia.</p>';
    return;
  }
  const analisis = analisisTendencia(docs, baseTendencia());
  if (!analisis.length) {
    cont.innerHTML = '<p class="muted small">Sin métricas tendenciables en los informes de esta unidad.</p>';
    return;
  }
  const n = docs.length;
  const aviso = n < 2
    ? `<p class="muted small">Solo hay ${n} informe cargado para esta unidad: cada gráfica muestra un punto. Carga informes de otras fechas para trazar la tendencia y revelar degradación.</p>`
    : `<p class="muted small">${n} informes en el tiempo. Todas las gráficas comparten los mismos años: así se ve si varias pruebas cambian a la vez.</p>`;
  const nodos = lineaTiempoInformes(docs, opcionesNorma(kvsUnidadActiva())).map((p) => {
    const rotulo = etiquetaFecha(p.fecha, p.ano);
    return { ...p, rotulo, t: tiempo(ordenInforme(rotulo, p.ano)) };
  });
  const rango = rangoDe([{ puntos: nodos.filter((p) => p.t != null) }]);
  const secciones = evolucionSecciones(docs, (inf) => (state.bloquesCache.get(inf.id) || {}).bloques || []);
  // Lo que pide atención va primero, y dentro de eso lo peor.
  const orden = analisis.slice().sort((a, b) => (Number(b.relevante) - Number(a.relevante)) || (((b.estado && b.estado.nivel) ?? -1) - ((a.estado && a.estado.nivel) ?? -1)));
  cont.innerHTML = aviso
    + resumenUnidadHtml(analisis)
    + cronologiaHtml(nodos, rango)
    + planHtml(planDeAccion(analisis))
    + narrativaSectionHtml(docs)
    + `<div id="tendencia-bloques" class="tv-grid">${orden.map((m) => tarjetaHtml(m, rango)).join('')}</div>`
    + seccionesHtml(secciones, rango, (analisis.find((m) => m.key === 'tand') || {}).guia ?? UMBRALES.tand.guia);
  pintarNarrativaCache(docs); // restaura la narrativa ya generada para esta unidad
}

// Cuántas pruebas hay en cada estado y cuáles vienen empeorando.
function resumenUnidadHtml(analisis) {
  const cuenta = analisis.reduce((a, m) => {
    const c = m.estado ? m.estado.clase : 'b-n'; a[c] = (a[c] || 0) + 1; return a;
  }, {});
  const chip = (clase, lbl) => cuenta[clase] ? `<span class="pe-diag-chip ${clase}">${cuenta[clase]} ${lbl}</span>` : '';
  const chips = chip('b-g', 'dentro de norma') + chip('b-a', 'vigilar') + chip('b-o', 'investigar') + chip('b-r', 'fuera de norma') + chip('b-n', 'sin dato');
  const relevantes = analisis.filter((m) => m.relevante).map((m) => m.titulo);
  const empeoran = analisis.filter((m) => m.tendencia === 'empeora').map((m) => m.titulo);
  const aviso = (relevantes.length || empeoran.length)
    ? `<p class="pe-diag-watch">⚠ ${relevantes.length ? `Piden atención: ${esc(relevantes.join(' · '))}. ` : ''}${empeoran.length ? `Empeorando vs informe previo: ${esc(empeoran.join(' · '))}. ` : ''}IEEE pide comparar con los ensayos anteriores; NETA lo pide en resistencia de devanados, SFRA, DRM y DFR.</p>`
    : '';
  return `<div class="pe-diag-chips">${chips}</div>${aviso}`;
}

/* ─── El parque: todos los transformadores, prueba por prueba ─────
 * Se lee al abrir la pestaña (no antes) y se guarda mientras dure la página: cada unidad
 * cuesta un documento por informe y otro por su detalle. La unidad abierta se actualiza sola. */
const parque = { filas: new Map(), filtro: { sub: '', prueba: '', res: '' }, abierta: false, leyendo: 0 };
const TANDA_PARQUE = 6;
const idUnidad = (u) => u.id || u.serie;

function filaDe(u, informes, kvs) {
  const id = u.identidad || {}, base = { kvs, anoUnidad: u.ano_fabricacion ?? id.ano_fabricacion ?? null };
  return filaParque(informes, base, estadoVigente(informes, { minNeta: minNetaGohm(kvs[0]), ...base }));
}
const kvsDeUnidad = (u) => tensionesKv(u.tensiones || (u.identidad && u.identidad.tensiones));

function pintarParque() {
  const cont = $('tendencia-parque');
  if (!cont || !parque.abierta) return;
  const act = state.unidadActiva && (state.unidadActiva.serie || state.unidadActiva.id);
  const filas = state.unidades.map((u) => {
    const f = parque.filas.get(idUnidad(u));
    return { serie: String(u.serie || u.id), subestacion: u.subestacion || '', carga: f && f.fila ? 'lista' : f && f.fallo ? 'fallo' : 'leyendo', fila: f && f.fila };
  }).sort((a, b) => ordenParque({ serie: a.serie, ...a.fila }, { serie: b.serie, ...b.fila }));
  cont.innerHTML = parqueHtml(filas, parque.filtro, act);
}

async function leerUnidadParque(u) {
  const id = idUnidad(u);
  parque.filas.set(id, {});
  try {
    const informes = await listarInformes(id), detalle = new Map(), kvs = kvsDeUnidad(u);
    // El que falla queda sin su detalle: la fila lo dice como «vigilar», nunca en verde.
    await Promise.all(informes.map(async (inf) => { try { detalle.set(inf.id, await cargarBloques(id, inf.id)); } catch { /* sin detalle */ } }));
    // Si entretanto se abrió esa unidad, lo suyo ya está más fresco.
    if (!(parque.filas.get(id) || {}).fila) parque.filas.set(id, { fila: filaDe(u, completarTodos(informes, detalle, kvs), kvs) });
  } catch (err) {
    console.warn('[pruebas-electricas] parque', id, err);
    if (!(parque.filas.get(id) || {}).fila) parque.filas.set(id, { fallo: true });
  }
}

async function cargarParque() {
  if (!parque.abierta) return;
  pintarParque();
  while (parque.leyendo < TANDA_PARQUE) {
    const u = state.unidades.find((x) => !parque.filas.has(idUnidad(x)));
    if (!u) return;
    parque.leyendo += 1;
    leerUnidadParque(u).finally(() => { parque.leyendo -= 1; cargarParque(); });
  }
}

function abrirParque() {
  parque.abierta = true;
  // Lo que falló se vuelve a intentar cada vez que se abre la pestaña.
  for (const [id, f] of parque.filas) if (f.fallo) parque.filas.delete(id);
  cargarParque();
}

// La unidad abierta ya está leída y completa: su fila sale de ahí, siempre al día.
function actualizarFilaActiva() {
  const u = state.unidadActiva, reales = (state.informes || []).filter((i) => i && i.id && !i._seed);
  if (!u || reales.some((i) => !state.bloquesCache.has(i.id))) return;
  parque.filas.set(idUnidad(u), { fila: filaDe(u, state.informes, kvsUnidadActiva()) });
  pintarParque();
}

function onClickParqueTendencia(ev) {
  const btn = ev.target.closest('[data-tv-serie]');
  if (!btn) return;
  const v = btn.getAttribute('data-tv-serie'), u = state.unidades.find((x) => String(x.serie || x.id) === v);
  if (!u) return;
  const inp = $('serieInput');
  if (inp) inp.value = v;
  seleccionarUnidad(u);
  pintarParque();
  const sec = $('tendencia');
  if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ─── Narrativa de tendencia por IA (F3, on-demand) ───────────── */
// Clave de cache: la unidad y los datos que se narran. Si entra un informe, llegan sus
// mediciones o alguien corrige un valor, la lectura guardada ya no sirve y se vuelve a ofrecer.
function narrativaKey(informes) {
  const u = state.unidadActiva || {}, docs = informes || [];
  return `${u.id || u.serie || '-'}#${docs.length}#${JSON.stringify(resumenTendenciaParaIA(docs, baseTendencia()))}`;
}

// Convierte la narrativa (markdown breve de la IA) a HTML SEGURO: escapa todo,
// luego reaplica negritas **x**, viñetas "- " y saltos de línea. Nada de innerHTML
// con texto crudo del modelo (anti-XSS).
function narrativaToHtml(texto) {
  const lineas = String(texto || '').split('\n');
  let html = '';
  let enLista = false;
  for (const raw of lineas) {
    const l = raw.trim();
    const conNegrita = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    if (/^[-*]\s+/.test(l)) {
      if (!enLista) { html += '<ul>'; enLista = true; }
      html += `<li>${conNegrita(l.replace(/^[-*]\s+/, ''))}</li>`;
    } else {
      if (enLista) { html += '</ul>'; enLista = false; }
      if (l) html += `<p>${conNegrita(l)}</p>`;
    }
  }
  if (enLista) html += '</ul>';
  return html;
}

// Sección de la narrativa: botón on-demand + contenedor. Solo se ofrece si hay
// tendencia real (>=2 puntos en alguna métrica); con un solo informe no aplica.
function narrativaSectionHtml(informes) {
  if (!resumenTendenciaParaIA(informes, baseTendencia()).length) return '';
  return '<section class="pe-narrativa" id="narrativa-sec">'
    + '<div class="pe-narrativa-head">'
    + '<h4>Narrativa de tendencia <span class="norm">lectura por IA</span></h4>'
    + '<button type="button" class="btn-sm" id="btn-narrar">'
    + '<span class="i"><i data-lucide="sparkles"></i></span> Generar narrativa</button>'
    + '</div>'
    + '<div id="narrativa-cont"><p class="muted small">Genera una lectura en prosa de la evolución: qué métrica degrada, a qué ritmo y qué vigilar.</p></div>'
    + '</section>';
}

// Repinta la narrativa cacheada (si existe) al re-renderizar la unidad.
function pintarNarrativaCache(informes) {
  const cont = $('narrativa-cont');
  if (!cont) return;
  const key = narrativaKey(informes);
  const cache = state.narrativaCache.get(key);
  if (cache) cont.innerHTML = narrativaToHtml(cache);
  else if (state.narrativaEnCurso.has(key)) marcarNarrativaEnCurso();
  else if (isReady() && (informes || []).some((i) => i && i.id && !i._seed && !state.bloquesCache.has(i.id))) {
    // Sin las mediciones completas la IA narraría datos a medias, y la clave cambiaría
    // en mitad de la llamada.
    const btn = $('btn-narrar');
    if (btn) btn.disabled = true;
    cont.innerHTML = state.sinLeer.size ? '<p class="muted small">No se pudieron leer las mediciones: revisa la conexión y vuelve a abrir la unidad.</p>' : '<p class="muted small">Cargando las mediciones…</p>';
  }
}

// La pestaña se vuelve a pintar mientras la IA responde (llegan los bloques, entra otro
// informe): el botón y el recuadro se buscan de nuevo cada vez, nunca se guardan.
function marcarNarrativaEnCurso() {
  const btn = $('btn-narrar'), cont = $('narrativa-cont');
  if (btn) btn.disabled = true;
  if (cont) cont.innerHTML = '<p class="muted small">Generando narrativa con IA…</p>';
}

async function onGenerarNarrativa() {
  const btn = $('btn-narrar');
  const cont = $('narrativa-cont');
  const informes = state.informes || [];
  const key = narrativaKey(informes);
  if (!btn || !cont || state.narrativaEnCurso.has(key)) return;
  const cacheado = state.narrativaCache.get(key);
  if (cacheado) { cont.innerHTML = narrativaToHtml(cacheado); return; }
  const metricas = resumenTendenciaParaIA(informes, baseTendencia());
  if (!metricas.length) {
    cont.innerHTML = '<p class="muted small">No hay tendencia suficiente para narrar (se requieren 2+ informes).</p>';
    return;
  }
  state.narrativaEnCurso.add(key);
  marcarNarrativaEnCurso();
  // Solo se escribe si en pantalla sigue la unidad que se narró.
  const escribir = (html) => {
    const c = $('narrativa-cont');
    if (c && narrativaKey(state.informes) === key) c.innerHTML = html;
  };
  try {
    const u = state.unidadActiva || {};
    const res = await narrarTendencia({ serie: u.serie || u.id, metricas });
    state.narrativaCache.set(key, res.narrativa);
    escribir(narrativaToHtml(res.narrativa));
  } catch (err) {
    console.warn('[pruebas-electricas] narrarTendencia', err);
    escribir(`<p class="muted small">No se pudo generar la narrativa: ${esc(err && err.message || 'error')}.</p>`);
  } finally {
    state.narrativaEnCurso.delete(key);
    const b = $('btn-narrar');
    if (b && narrativaKey(state.informes) === key) b.disabled = false;
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
  }
}

/* ─── Vista MULTI-AÑO: cada prueba con TODOS los INFORMES superpuestos ───────
 * Una gráfica por prueba; superpone TODOS los INFORMES del libro CONSERVANDO las
 * fases (una línea por informe×fase, valores REALES sin reducir → no degrada ni
 * distorsiona). Clave = el INFORME (no el año): dos ensayos del MISMO año NO se
 * colapsan (serie 450108 tiene 2 en 2021). Filtros: INFORME **global** (chips
 * arriba con la fecha, aplican a TODAS las pruebas del libro) + FASE **por
 * gráfica**. Color por INFORME (consistente entre gráficas). ADITIVA: NO toca la
 * calificación global ni el motor (reusa `svgBloque` + `bloquesMultiAno`). */
const COLORES_ANO = ['#1d4ed8', '#0d9488', '#dc2626', '#7c3aed', '#ea580c', '#0891b2', '#65a30d', '#db2777', '#0f766e', '#9333ea'];

// Descarga la ficha de referencia JSON de UNA prueba (docs/pruebas/NN-*.json) para
// que el director la edite y la devuelva pidiendo modificaciones/mejoras (ADR-048).
// La ruta es relativa a la PÁGINA (pages/…) → sube a la raíz y entra a docs/.
// `docs/` se publica en GitHub Pages (pages.yml sube `path: .` + .nojekyll).
/**
 * Abre la ficha normativa de una prueba en un panel legible.
 *
 * El repositorio trae una ficha curada por prueba (`docs/pruebas/*.json`) con qué mide
 * cada ensayo, contra qué normas y con qué umbrales. Solo dos tenían botón; las
 * otras ocho estaban publicadas y sin forma de abrirlas. Se MUESTRAN, no solo
 * se descargan: el criterio se consulta al lado del veredicto (ADR-067).
 */
function verFichaPrueba(fichaId) {
  const modal = document.getElementById('pe-ficha-modal');
  const cuerpo = document.getElementById('pe-ficha-cuerpo');
  const titulo = document.getElementById('pe-ficha-titulo');
  if (!modal || !cuerpo) return;
  cuerpo.innerHTML = '<p class="muted">Cargando el criterio…</p>';
  modal.hidden = false;
  modal.classList.add('is-on');

  fetch('../docs/pruebas/' + fichaId + '.json')
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then((j) => {
      if (titulo) titulo.textContent = j.nombre || fichaId;
      const cu = j.criterio_y_umbrales || {};
      const bloque = (t, html) => html
        ? '<div class="pe-ficha-sec"><h4>' + esc(t) + '</h4>' + html + '</div>' : '';
      const lista = (arr) => '<ul>' + (arr || []).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';

      const normas = (cu.normas_multinorma || []).map((n) =>
        '<tr><td>' + esc(n.norma) + '</td><td>' + esc(n.umbral) + '</td><td class="muted small">'
        + esc(n.tipo || '') + '</td></tr>').join('');

      const umbral = cu.umbral_vigente
        ? '<table class="pe-ficha-tabla">' + Object.entries(cu.umbral_vigente)
            .filter(([k]) => !k.startsWith('_'))
            .map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + esc(v) + '</td></tr>').join('')
          + '</table>'
        : '';

      cuerpo.innerHTML = ''
        + bloque('Criterio del tablero', cu.criterio_scorecard
            ? '<p><b>' + esc(cu.criterio_scorecard) + '</b></p>' : '')
        + bloque('Cómo se calcula', cu.formula ? '<p class="mono">' + esc(cu.formula) + '</p>' : '')
        + bloque('Qué se mide', cu.metrica_peor_caso
            ? '<p>' + esc(cu.metrica_peor_caso) + '</p>' : '')
        + bloque('Umbral vigente', umbral)
        + bloque('Normas aplicables', normas
            ? '<table class="pe-ficha-tabla"><thead><tr><th>Norma</th><th>Umbral</th><th>Tipo</th>'
              + '</tr></thead><tbody>' + normas + '</tbody></table>' : '')
        + bloque('Notas', (j.notas && j.notas.length) ? lista(j.notas) : '')
        + '<p class="muted small">Diagnóstico del motor: ' + esc(j.diagnostico_motor || '—')
        + ' · <button type="button" class="pe-ficha-btn" data-descargar="' + esc(fichaId)
        + '">descargar esta ficha (JSON)</button></p>';
    })
    .catch((e) => {
      cuerpo.innerHTML = '<p>No se pudo abrir el criterio de esta prueba: ' + esc(e.message) + '</p>';
    });
}

function cerrarFichaPrueba() {
  const modal = document.getElementById('pe-ficha-modal');
  if (!modal) return;
  modal.classList.remove('is-on');
  modal.hidden = true;
}

// Delegación: los botones «criterio» nacen con cada render del scorecard.
if (typeof document !== 'undefined') {
  document.addEventListener('click', (ev) => {
    const ver = ev.target.closest('[data-ficha]');
    if (ver) { verFichaPrueba(ver.getAttribute('data-ficha')); return; }
    const bajar = ev.target.closest('[data-descargar]');
    if (bajar) { descargarFichaPrueba(bajar.getAttribute('data-descargar'), bajar.getAttribute('data-descargar')); return; }
    if (ev.target.closest('[data-cerrar-ficha]')) cerrarFichaPrueba();
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') cerrarFichaPrueba();
  });
}

function descargarFichaPrueba(fichaId, nombre) {
  fetch('../docs/pruebas/' + fichaId + '.json')
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then((j) => {
      const blob = new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = (nombre || fichaId) + '.json'; document.body.appendChild(a); a.click();
      a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 0);
    })
    .catch((e) => { console.warn('[ficha JSON]', e); alert('No se pudo descargar el JSON de la prueba: ' + e.message); });
}

function montarMultiAno() {
  const cont = $('pe-consolidado');
  if (!cont) return;
  // El apartado "Nomenclatura y secciones de aislamiento" (#nomencl) se reubica
  // DENTRO del segmento tan δ ("Factor de potencia a los devanados", ADR-049). Si en
  // un render previo quedó dentro de `cont`, rescátalo a su contenedor estable ANTES
  // de cualquier innerHTML para no destruirlo; luego se re-inserta en el panel tan δ.
  const nomNode = document.getElementById('nomencl');
  const scopeHome = document.getElementById('tablero-scope');
  if (nomNode && scopeHome && cont.contains(nomNode)) scopeHome.appendChild(nomNode);
  const docs = ordenarInformes((state.informes || []).filter((i) => i && i.id && !i._seed));
  const items = docs.map((inf) => {
    const d = state.bloquesCache.get(inf.id);
    // `config` (estrella/delta del grupo de conexión) → desambigua dos informes
    // del MISMO día (trafo móvil doble config, ADR-014/028).
    return { ano: inf.ano, fecha: inf.fecha, id: inf.id, config: configInforme(inf), ...opcionesNorma(kvsDeInforme(inf)), equipoNuevo: esEquipoNuevo(inf, anoUnidadActiva()), bloques: (d && d.bloques) || [] };
  }).filter((it) => it.bloques.length);
  // El FACTOR DE POTENCIA / tan δ de devanados se CONDENSA en su propio panel
  // (tendencia año tras año + filtros año/grupo/tensión/devanado) — ADR-029, a
  // pedido del director: "todo el tan δ se aprecia AQUÍ, no más gráficas de tan δ".
  // Por eso se EXCLUYE la familia 'tand' del overlay genérico de abajo.
  const esTand = (b) => { const f = familiaMA(b); return !!f && f.key === 'tand'; }; // reconoce tan/FP/factor de potencia (no solo "tan")
  const tandItems = docs.map((inf) => {
    const d = state.bloquesCache.get(inf.id);
    const t = unirTand(((d && d.bloques) || []).filter(esTand), inf.ano); // puede traer varios bloques
    return t ? { id: inf.id, label: etiquetaFecha(inf.fecha, inf.ano), ano: inf.ano, config: configInforme(inf), kvAT: kvsDeInforme(inf)[0] ?? null, bloque: t } : null;
  }).filter(Boolean);
  // La CORRIENTE DE EXCITACIÓN se condensa en su propio panel (espejo del tan δ;
  // discrimina por NIVEL DE TENSIÓN + patrón de fases + W de pérdidas — ADR-041). Ya
  // está EXCLUIDA del overlay genérico vía `excluidaDelOverlay`; aquí cada informe
  // aporta TODOS sus bloques de excitación (puede traer varios niveles).
  const esExc = (b) => { const f = familiaMA(b); return !!f && f.key === 'excitacion'; };
  const excItems = docs.map((inf) => {
    const d = state.bloquesCache.get(inf.id);
    const excs = ((d && d.bloques) || []).filter(esExc).map((b) => ({ titulo: b.titulo, bloque: b }));
    return excs.length ? { id: inf.id, label: etiquetaFecha(inf.fecha, inf.ano), ano: inf.ano, config: configInforme(inf), kvs: kvsDeInforme(inf), excs } : null;
  }).filter(Boolean);
  const bloques = bloquesMultiAno(items).filter((b) => !excluidaDelOverlay(b.prueba));
  // Panel "Valores por prueba" (ADR-044/045): acordeón por nivel + diagnóstico/
  // análisis conforme a norma. ADITIVO: NO toca el scorecard ni el motor; reusa
  // dominio. Identidad por INFORME (label = fecha; dos del mismo año no colapsan).
  // Incluye EXCITACIÓN (ADR-045, a pedido del director): COEXISTE con su panel de
  // gráficas de arriba — la vista tabular es COMPLEMENTARIA, no lo reemplaza.
  const panelInformes = items.map((it) => ({ ...it, label: etiquetaFecha(it.fecha, it.ano) }));
  // Excitación NO va aquí: tiene su propio SEGMENTO unificado (gráficas + tablas)
  // arriba (ADR-048). Las demás pruebas siguen en "Valores por prueba".
  const PRUEBAS_VP = ['relacion', 'resistencia', 'aislamiento', 'bushing', 'collar'];
  const famsVP = PRUEBAS_VP.filter((fam) => panelInformes.some((inf) =>
    (inf.bloques || []).some((b) => { const f = familiaMA(b); return f && f.key === fam; })));
  if (!bloques.length && !tandItems.length && !excItems.length && !famsVP.length) {
    cont.innerHTML = '<p class="muted small">Aún no hay gráficas extraídas para superponer. Abre/sube informes con análisis IA.</p>';
    return;
  }
  cont.innerHTML = '';
  // Estas gráficas y tablas muestran lo que se leyó del PDF. Donde alguien corrigió un
  // dato se dice al lado, para que nadie lea como vigente un valor descartado.
  const avisoMano = (key) => {
    const con = items.filter((it) => it.bloques.some((b) => (familiaMA(b) || {}).key === key)).map((it) => docs.find((d) => d.id === it.id)).filter((inf) => pruebaCorregida(inf, key));
    if (!con.length) return null;
    const cuales = con.map((inf) => { const f = filasCorregidas(inf, key).filter(Boolean); return etiquetaFecha(inf.fecha, inf.ano) + (f.length ? ` (${f.join(', ')})` : ''); });
    return Object.assign(document.createElement('p'), { className: 'pe-aviso-mano', textContent:
      `Corregido a mano en el informe ${cuales.join(' · ')}: aquí se ve lo que se leyó del PDF. El dato corregido es el que cuenta en ${informesVigentes(docs).some((i) => con.includes(i)) ? '«Calificación global por prueba» y en ' : ''}la pestaña «Tendencia».` });
  };
  const avisar = (donde, key) => { const a = avisoMano(key); if (a) donde.appendChild(a); };
  // SEGMENTO "Factor de Potencia / Tan δ — devanados" (espejo del de excitación,
  // ADR-048): unifica en UNA tarjeta el conjunto completo en el orden actual →
  // (1) gráficas (tan δ por sección / tendencia / tip-up + nomenclatura ADR-049,
  // `montarPanelTand`) + (2) tablas (acordeón con detalle y evaluación por informe,
  // valores fuera de criterio en rojo, `montarPanelPrueba('tand')`) + botón JSON de
  // referencia (`docs/pruebas/01-factor-potencia-aislamiento.json`). Tan δ NO va en
  // "Valores por prueba" (no se duplica). NO toca scorecard/motor.
  if (tandItems.length) {
    const seg = document.createElement('section'); seg.className = 'pe-seg'; seg.id = 'seg-tand';
    const head = document.createElement('div'); head.className = 'pe-seg-head';
    head.innerHTML = '<span class="pe-seg-ico">tanδ</span><div><div class="pe-seg-tl">Factor de Potencia / Tan δ — devanados</div>'
      + '<div class="pe-seg-sub">aislamiento por sección · NETA: ≤ 0.5% · IEEE: ≤ 0.5% (0.4% desde 230 kV) · 1.0% es el límite de servicio</div></div>';
    const acts = document.createElement('div'); acts.className = 'pe-seg-actions';
    const btnJson = document.createElement('button'); btnJson.type = 'button'; btnJson.className = 'pe-seg-json';
    btnJson.textContent = '⬇ JSON de esta prueba';
    btnJson.addEventListener('click', () => descargarFichaPrueba('01-factor-potencia-aislamiento', 'factor-potencia-aislamiento'));
    acts.appendChild(btnJson); head.appendChild(acts); seg.appendChild(head);
    const body = document.createElement('div'); body.className = 'pe-seg-body';
    body.appendChild(Object.assign(document.createElement('div'), { className: 'pe-seg-subh', textContent: 'Gráficas — tan δ por sección / tendencia / tip-up' }));
    avisar(body, 'tand');
    const hostG = document.createElement('div'); body.appendChild(hostG);
    montarPanelTand(hostG, tandItems);
    // Nomenclatura + secciones de aislamiento DEBAJO de las gráficas pero ANTES del
    // bloque "Análisis conforme a norma" (`.pe-analisis-box`) del panel tan δ (ADR-049).
    if (nomNode) {
      const analisis = hostG.querySelector('.pe-analisis-box');
      if (analisis) hostG.insertBefore(nomNode, analisis); else hostG.appendChild(nomNode);
    }
    body.appendChild(Object.assign(document.createElement('div'), { className: 'pe-seg-divider' }));
    body.appendChild(Object.assign(document.createElement('div'), { className: 'pe-seg-subh', textContent: 'Tablas + diagnóstico conforme a norma' }));
    avisar(body, 'tand');
    const hostT = document.createElement('div'); body.appendChild(hostT);
    seg.appendChild(body); cont.appendChild(seg);
    montarPanelPrueba(hostT, 'tand', panelInformes);
    // `montarPanelPrueba` rotula con su propio <h2>; dentro del segmento eso duplica el
    // título → se retira (el encabezado + el subtítulo "Tablas…" ya lo nombran).
    const h2t = hostT.querySelector('h2'); if (h2t) h2t.remove();
  }
  // SEGMENTO "Corriente de excitación" (ADR-048): unifica EN UNA tarjeta su
  // conjunto completo en el orden actual → (1) gráficas (barras+curvas por nivel,
  // `montarPanelExcitacion`) + (2) tablas (acordeón por nivel con veredicto,
  // `montarPanelPrueba`), + botón de descarga del JSON de referencia de la prueba
  // (`docs/pruebas/03-corriente-excitacion.json`, para edición/feedback). Excitación
  // queda FUERA de "Valores por prueba" (no se duplica). NO toca scorecard/motor.
  if (excItems.length) {
    const seg = document.createElement('section'); seg.className = 'pe-seg'; seg.id = 'seg-excitacion';
    const head = document.createElement('div'); head.className = 'pe-seg-head';
    head.innerHTML = '<span class="pe-seg-ico">Iexc</span><div><div class="pe-seg-tl">Corriente de excitación</div>'
      + '<div class="pe-seg-sub">por nivel de tensión · NETA: patrón de fases · IEEE: externas ≤ 10%</div></div>';
    const acts = document.createElement('div'); acts.className = 'pe-seg-actions';
    const btnJson = document.createElement('button'); btnJson.type = 'button'; btnJson.className = 'pe-seg-json';
    btnJson.textContent = '⬇ JSON de esta prueba';
    btnJson.addEventListener('click', () => descargarFichaPrueba('03-corriente-excitacion', 'corriente-excitacion'));
    acts.appendChild(btnJson); head.appendChild(acts); seg.appendChild(head);
    const body = document.createElement('div'); body.className = 'pe-seg-body';
    body.appendChild(Object.assign(document.createElement('div'), { className: 'pe-seg-subh', textContent: 'Gráficas — por nivel de tensión' }));
    avisar(body, 'excitacion');
    const hostG = document.createElement('div'); body.appendChild(hostG);
    body.appendChild(Object.assign(document.createElement('div'), { className: 'pe-seg-divider' }));
    body.appendChild(Object.assign(document.createElement('div'), { className: 'pe-seg-subh', textContent: 'Tablas + diagnóstico conforme a norma' }));
    avisar(body, 'excitacion');
    const hostT = document.createElement('div'); body.appendChild(hostT);
    seg.appendChild(body); cont.appendChild(seg);
    montarPanelExcitacion(hostG, excItems);
    montarPanelPrueba(hostT, 'excitacion', panelInformes);
    // `montarPanelPrueba` rotula con su propio <h2> (nombre de la prueba); dentro
    // del segmento eso DUPLICA el título → se retira (el encabezado del segmento + el
    // subtítulo "Tablas…" ya lo nombran). No se toca el módulo (lo usan otras pruebas).
    const h2t = hostT.querySelector('h2'); if (h2t) h2t.remove();
  }
  // Panel "Valores por prueba" — una tarjeta por prueba sin panel dedicado (ADR-044).
  if (famsVP.length) {
    const sec = document.createElement('section'); sec.className = 'pe-vp-seccion'; sec.style.margin = '0 0 18px';
    sec.appendChild(Object.assign(document.createElement('h3'), { textContent: 'Valores por prueba — tabla + diagnóstico conforme a norma', style: 'margin:0 0 8px' }));
    cont.appendChild(sec);
    famsVP.forEach((fam) => {
      avisar(sec, fam);
      const host = document.createElement('div'); host.style.margin = '0 0 14px'; sec.appendChild(host);
      montarPanelPrueba(host, fam, panelInformes);
    });
  }
  if (!bloques.length) return; // solo paneles condensados (tan δ / excitación / valores por prueba) → listo
  // TODOS los informes presentes en el libro (filtro GLOBAL). Identidad = _rep
  // (no el año → no colapsa dos del mismo año); etiqueta = fecha/año; color fijo por informe.
  const repInfo = new Map();
  for (const b of bloques) for (const s of b.series) if (!repInfo.has(s._rep)) repInfo.set(s._rep, { label: s._repLabel, ano: s._ano });
  const repsAll = [...repInfo.keys()].sort((a, c) => {
    const A = repInfo.get(a), C = repInfo.get(c);
    return ordenInforme(A.label, A.ano) - ordenInforme(C.label, C.ano);
  });
  const colorRep = (r) => COLORES_ANO[Math.max(0, repsAll.indexOf(r)) % COLORES_ANO.length];
  // POR DEFECTO: TODOS los años superpuestos = la TENDENCIA año a año completa
  // (lo que el director pidió ver de entrada: "tendencia año a año para todas las
  // pruebas"). Cada sub-prueba está en su propia gráfica (no se mezclan escalas),
  // así que el overlay es legible. Los chips permiten ENFOCAR a uno o varios años;
  // el toggle alterna Todos ↔ solo el más reciente. ADR-028. `repsAll` asc → el
  // último es el más reciente.
  const masReciente = repsAll[repsAll.length - 1];
  if (!(state.multiAnoReps instanceof Set) || ![...state.multiAnoReps].every((r) => repsAll.includes(r)) || !state.multiAnoReps.size)
    state.multiAnoReps = new Set(repsAll);
  const selR = state.multiAnoReps;

  // (cont ya fue limpiado arriba y puede contener el panel tan δ; aquí se APILA el
  // resto de pruebas, sin borrar lo anterior.)
  if (tandItems.length || excItems.length) cont.appendChild(Object.assign(document.createElement('h3'), { textContent: 'Demás pruebas · todos los años', style: 'margin:6px 0 8px' }));
  const intro = document.createElement('p');
  intro.className = 'muted small'; intro.style.margin = '0 0 6px';
  intro.innerHTML = `Cada gráfica es una prueba con <b>todos los años superpuestos</b> (la tendencia año a año; color por año). `
    + `${repsAll.length} informe(s) en el libro. <b>Enfoca</b> con los chips de abajo (uno o varios años), `
    + `usa <b>"Solo último"</b> para ver solo el más reciente, y filtra por <b>fase</b> en cada gráfica.`;
  cont.appendChild(intro);

  const gbar = document.createElement('div');
  gbar.className = 'pe-fase-chips';
  gbar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 12px';
  gbar.appendChild(Object.assign(document.createElement('span'),
    { textContent: 'Años (suma para comparar):', style: 'font-size:12px;color:#475569' }));
  const host = document.createElement('div');

  const pintarTodo = () => {
    host.innerHTML = '';
    for (const b of bloques) {
      const fases = [...new Set(b.series.map((s) => s._fase).filter(Boolean))];
      if (!b._selF) b._selF = new Set(fases);
      const selF = b._selF;
      const wrap = document.createElement('div'); wrap.className = 'pe-bloque-grupo';
      const h = document.createElement('h3'); h.textContent = b.titulo;
      wrap.appendChild(h);
      const fam = familiaMA(b);
      if (fam) avisar(wrap, fam.key);
      const chartBox = document.createElement('div'); chartBox.className = 'chartbox';
      const repintar = () => {
        chartBox.innerHTML = '';
        const series = b.series
          .filter((s) => selR.has(s._rep) && (!fases.length || selF.has(s._fase)))
          .map((s) => ({ ...s, color: colorRep(s._rep) }));
        const svg = series.length ? svgBloque({ ...b, series }) : null;
        if (svg) chartBox.appendChild(svg);
        else chartBox.innerHTML = '<p class="muted small">Sin series para los filtros activos.</p>';
      };
      if (fases.length > 1) {
        const fbar = document.createElement('div');
        fbar.className = 'pe-fase-chips';
        fbar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:2px 0 6px';
        fbar.appendChild(Object.assign(document.createElement('span'),
          { textContent: 'Fases:', style: 'font-size:12px;color:#475569' }));
        fases.forEach((f) => {
          const btn = document.createElement('button'); btn.type = 'button';
          btn.className = 'pe-fase-chip' + (selF.has(f) ? ' is-on' : '');
          btn.textContent = f;
          btn.addEventListener('click', () => {
            if (selF.has(f)) { if (selF.size > 1) selF.delete(f); } else selF.add(f);
            btn.classList.toggle('is-on', selF.has(f)); repintar();
          });
          fbar.appendChild(btn);
        });
        wrap.appendChild(fbar);
      }
      wrap.appendChild(chartBox);
      host.appendChild(wrap);
      repintar();
    }
  };

  // Chips por año/informe + un toggle con etiqueta DINÁMICA: si están TODOS
  // seleccionados (defecto) ofrece "Solo último"; si no, ofrece "Todos". Así el
  // botón siempre dice la acción disponible (más claro que un "Todos" fijo).
  const yearBtns = new Map();
  const allBtn = document.createElement('button'); allBtn.type = 'button';
  allBtn.className = 'pe-fase-chip';
  const syncAll = () => {
    const todos = selR.size === repsAll.length;
    allBtn.classList.toggle('is-on', todos && repsAll.length > 1);
    allBtn.textContent = todos ? 'Solo último' : 'Todos';
    allBtn.title = todos ? 'Ver solo el informe más reciente' : 'Ver todos los años (tendencia completa)';
  };
  allBtn.addEventListener('click', () => {
    if (selR.size === repsAll.length) { selR.clear(); if (masReciente != null) selR.add(masReciente); }
    else repsAll.forEach((r) => selR.add(r));
    yearBtns.forEach((b, r) => b.classList.toggle('is-on', selR.has(r)));
    syncAll(); pintarTodo();
  });
  gbar.appendChild(allBtn);

  repsAll.forEach((r) => {
    const info = repInfo.get(r) || {};
    const btn = document.createElement('button'); btn.type = 'button';
    btn.className = 'pe-fase-chip' + (selR.has(r) ? ' is-on' : '');
    btn.textContent = info.label || r;
    btn.title = `Informe ${info.label || r}`;
    btn.style.setProperty('--c', colorRep(r));
    btn.addEventListener('click', () => {
      if (selR.has(r)) { if (selR.size > 1) selR.delete(r); } else selR.add(r);
      btn.classList.toggle('is-on', selR.has(r)); syncAll(); pintarTodo();
    });
    yearBtns.set(r, btn);
    gbar.appendChild(btn);
  });
  syncAll();
  cont.appendChild(gbar);
  cont.appendChild(host);
  pintarTodo();
}

// Lo que la calificación necesita y solo está en los bloques del informe: el FP y la
// capacitancia de cada buje frente a SU placa, el índice de polarización y lo que el
// informe trae medido sin campo canónico (núcleo, reactancia, bobinas de la relación).
// Se deriva EN MEMORIA cada vez (no escribe en Firestore), así un informe guardado hace
// meses se califica con el mismo criterio que uno nuevo (99 §285).
function completarDeBloques(informes) {
  for (const inf of informes || []) {
    if (inf) inf.sin_detalle = state.sinLeer.has(inf.id);
    const d = inf && state.bloquesCache.get(inf.id);
    if (!d || !d.bloques || !d.bloques.length) continue;
    const { medido, bushing, ip_min } = completarInforme(inf, d.bloques, kvsUnidadActiva());
    Object.assign(inf, { medido }, bushing ? { bushing } : {}, ip_min != null ? { ip_min } : {});
  }
  anotarCambios(informes);
}

// Tendencia (cada métrica contra su norma) + KPI del estado vigente. Determinista
// desde los campos canónicos (no IA). Se repinta al llegar los bloques.
function pintarVeredictos() {
  completarDeBloques(state.informes);
  renderTendenciaUI(state.informes);
  actualizarFilaActiva();
  const est = estadoVigente(state.informes, opcionesNorma(kvsUnidadActiva()));
  const ult = informesVigentes(state.informes), etq = etiquetasInformes(state.informes);
  pintarKpiEstado(ult.length ? `${est.etiqueta || '—'}` : '—', ult.length ? `${ult.length > 1 ? 'Informes vigentes' : 'Informe vigente'} ${ult.map((i) => etq.get(i.id)).join(', ')}` : '', ult.length ? est.clase : '');
}

// El recuadro toma el color de su resultado (b-g, b-a, b-o, b-r); sin veredicto, ninguno.
function pintarKpiEstado(texto, titulo, clase) {
  const kpi = $('kpi-estado');
  if (!kpi) return;
  kpi.textContent = texto;
  kpi.title = titulo;
  const caja = kpi.closest('.kpi');
  if (!caja) return;
  caja.classList.remove('is-g', 'is-a', 'is-o', 'is-r');
  const color = (String(clase || '').match(/^b-([gaor])$/) || [])[1];
  if (color) caja.classList.add(`is-${color}`);
}

function renderInformesUI(informes) {
  state.informes = informes || [];
  completarDeBloques(state.informes);
  const u = state.unidadActiva || {};

  // Scorecard: arranca con la matriz canónica (multi-año) como base/fallback;
  // si el informe vigente trae bloques de la IA, montarBloques la SOBREESCRIBE
  // con el scorecard derivado de la lectura IA (fuente de verdad, sin los
  // errores de mapeo rígido — ADR-007 / rediseño). Las secciones de detalle
  // rígidas se retiraron: el cuerpo del informe son los bloques.
  renderMatriz($('matrix'), state.informes, opcionesNorma(kvsUnidadActiva()));

  // Historial + KPI de conteo
  renderInformes($('reportlist'), state.informes, {
    serieUnidad: u.serie,
    kpiEl: $('kpi-informes'),
    canDelete: isReady() && esAdmin()
  });

  pintarVeredictos();

  // Análisis detallado (bloques flexibles, ADR-006): carga perezosa async,
  // no bloquea el render normativo de arriba.
  montarBloques(u.id || u.serie, state.informes);
}

/**
 * Monta el "Análisis detallado": carga perezosa el diagnóstico de extracción
 * (bloques + interpretación cruda, Firestore ADR-007) de cada informe REAL de
 * la unidad y lo pinta agrupado por año (más reciente primero), reusando el
 * render genérico de Fase 1. Para admin añade el panel de interpretación cruda
 * (ADR-007). Los informes seed no tienen diagnóstico. Cache por informeId:
 * onSnapshot re-renderiza seguido y no debe refetchear. Falla suave.
 */
// Rellena los campos canónicos NUEVOS (identidad/placa + FP de bujes) de un
// informe a partir de su diagnóstico YA almacenado (sin re-llamar a la IA). Solo
// actúa si faltan y el diagnóstico los tiene → migración silenciosa e instantánea
// de informes guardados antes de ADR-013/014.
async function backfillCanonicos(unidadId, inf) {
  if (!inf || !inf.id) return;
  const diag = state.bloquesCache.get(inf.id);
  if (!diag) return;
  const parche = {};
  // Identidad/placa: de mediciones_raw.unidad (la placa que leyó la IA).
  const u = (diag.mediciones_raw && diag.mediciones_raw.unidad) || null;
  if (!inf.identidad && u && (u.tensiones || u.grupo_conexion)) {
    parche.identidad = {
      tensiones: u.tensiones || '', grupo_conexion: u.grupo_conexion || '',
      potencia: u.potencia || '', fabricante: u.fabricante || '',
      ano_fabricacion: (u.ano_fabricacion != null ? u.ano_fabricacion : null),
      subestacion: u.subestacion || '', ubicacion: u.ubicacion || '',
      refrigeracion: u.refrigeracion || '', frecuencia: u.frecuencia || '', fases: u.fases || ''
    };
  }
  // FP de bujes canónico: derivado de los bloques almacenados.
  if (!inf.bushing && diag.bloques && diag.bloques.length) {
    const b = derivarBushing(conAno(diag.bloques, inf.ano));
    if (b) parche.bushing = b;
  }
  if (!Object.keys(parche).length) return;
  try {
    await actualizarInforme(unidadId, inf.id, parche);
    Object.assign(inf, parche); // refleja en memoria sin esperar el onSnapshot
    console.info(`[pruebas-electricas] backfill ${inf.ano || 's/a'}:`, Object.keys(parche).join(', '));
  } catch (e) { console.warn('[pruebas-electricas] backfill', e); }
}

// Etiquetas de informe con desambiguación estrella/delta del mismo día (ADR-028):
// si dos informes coinciden en fecha, se añade su config (estrella/delta). Map id→etiqueta.
function etiquetasInformes(infos) {
  const meta = (infos || []).map((inf) => ({ id: inf.id, label: etiquetaFecha(inf.fecha, inf.ano), config: configInforme(inf) }));
  const cnt = {};
  for (const m of meta) cnt[m.label] = (cnt[m.label] || 0) + 1;
  const out = new Map();
  const veces = {};
  // Dos con la misma fecha y conexión se numeran, siempre en el mismo orden.
  for (const m of [...meta].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))) {
    const t = (cnt[m.label] > 1 && m.config) ? `${m.label} · ${m.config}` : m.label;
    veces[t] = (veces[t] || 0) + 1;
    out.set(m.id, veces[t] > 1 ? `${t} (${veces[t]})` : t);
  }
  return out;
}

async function montarBloques(unidadId, informes) {
  const cont = $('bloques-cont');
  if (!cont) return;
  const reales = (informes || []).filter((i) => i && i.id && !i._seed);
  if (!isReady() || !unidadId || !reales.length) {
    cont.innerHTML = '<p class="muted small">Sin análisis detallado para esta unidad.</p>';
    montarMultiAno(); // que no queden en pantalla las gráficas de la unidad anterior
    return;
  }
  await Promise.all(reales.map(async (inf) => {
    if (state.bloquesCache.has(inf.id)) return;
    // Si falla no se guarda: así se vuelve a intentar, y la pantalla dice que falta.
    try { const d = await cargarBloques(unidadId, inf.id); state.bloquesCache.set(inf.id, d); state.sinLeer.delete(inf.id); }
    catch { if (!state.bloquesCache.has(inf.id)) state.sinLeer.add(inf.id); }
  }));
  // Backfill INSTANTÁNEO (sin IA) de los campos canónicos nuevos (identidad/placa
  // + FP de bujes) en informes guardados ANTES de ADR-013/014: se derivan del
  // diagnóstico YA almacenado (mediciones_raw + bloques). Evita tener que
  // reprocesar (2–5 min de IA) solo para poblar estos campos. Best-effort.
  await Promise.all(reales.map((inf) => backfillCanonicos(unidadId, inf)));
  // La unidad pudo cambiar mientras cargaba: aborta si ya no es la activa.
  const act = state.unidadActiva && (state.unidadActiva.id || state.unidadActiva.serie);
  // También si llegó otra lista de informes: ese montaje ya va en camino.
  if (act !== unidadId || informes !== state.informes) return;
  completarDeBloques(reales);
  pintarVeredictos();
  // El editor pudo abrirse antes de que llegaran: ahora ya se sabe qué dejaría de contar.
  if ($('ed_cargando') && $('ov').classList.contains('on') && state.bloquesCache.has(ED.informeId)) { cosecharEditor(); renderEditor(); }
  const admin = esAdmin();
  const ordenados = ordenarInformes(reales).reverse(); // el más reciente primero
  // Informes mostrables (con diagnóstico; admin ve también los sin gráficas, para
  // inspeccionar el crudo). El director NO quiere TODOS apilados verticalmente: se
  // muestra UNO a la vez (defecto = vigente) con su detalle COMPLETO — gráficas +
  // TABLAS + veredicto — y un SELECTOR de chips para ver cualquier informe (sus
  // tablas) individualmente. La tendencia entre años vive en el multi-año (abajo).
  const mostrables = ordenados.filter((inf) => {
    const d = state.bloquesCache.get(inf.id);
    return d && (admin || (d.bloques && d.bloques.length));
  });
  const faltan = reales.filter((inf) => state.sinLeer.has(inf.id));
  cont.innerHTML = faltan.length
    ? `<p class="pe-aviso-mano">No se pudo leer el detalle de ${esc(faltan.map((i) => etiquetaFecha(i.fecha, i.ano)).join(', '))}: su calificación está incompleta. Revisa la conexión y vuelve a abrir la unidad.</p>` : '';
  if (!mostrables.length && !faltan.length) {
    cont.innerHTML = '<p class="muted small">Esta unidad aún no tiene análisis detallado extraído por IA.</p>';
  } else if (mostrables.length) {
    // Etiquetas con desambiguación estrella/delta del mismo día (ADR-028).
    const etq = etiquetasInformes(reales);
    let selId = informeVigente([...mostrables].reverse()).id; // el vigente por defecto
    const selBar = document.createElement('div');
    selBar.className = 'pe-fase-chips';
    selBar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 12px';
    selBar.appendChild(Object.assign(document.createElement('span'),
      { textContent: 'Informe:', style: 'font-size:12px;color:#475569' }));
    const detalle = document.createElement('div');
    const pintarDetalle = () => {
      detalle.innerHTML = '';
      const inf = mostrables.find((i) => i.id === selId) || mostrables[0];
      const data = state.bloquesCache.get(inf.id);
      const enc = encabezadoInforme(inf);
      if (enc) detalle.appendChild(enc);
      // Al confirmar un informe viejo se marcan todas sus pruebas: aquí, solo las que trae.
      const trae = (key) => metricaPrueba(key, inf) != null || ((data && data.bloques) || []).some((b) => familiaPrueba(b) === key);
      const mano = FAMILIAS_SCORE.filter((f) => trae(f.key)).map((f) => [f.label, loCorregido(inf, f.key)]).filter(([, c]) => c).map(([l, c]) => (c === 'dato' ? l : `${l} (${c})`));
      const decir = (t) => detalle.appendChild(Object.assign(document.createElement('p'), { className: 'pe-aviso-mano', textContent: t }));
      if (mano.length) decir(`Corregido a mano en este informe: ${mano.join(' · ')}. El resultado y la tendencia usan el dato corregido; estas gráficas y tablas muestran lo que se leyó del PDF.`);
      if (corregidoSinMarca(inf)) decir(AVISO_SIN_MARCA);
      const aparte = textoAparte((data && data.bloques) || [], inf);
      if (aparte) detalle.appendChild(Object.assign(document.createElement('p'), { className: 'muted small', textContent: aparte }));
      const grupo = document.createElement('div');
      grupo.className = 'pe-bloque-grupo';
      grupo.setAttribute('data-bloque-ano', inf.ano != null ? String(inf.ano) : '');
      const h = document.createElement('h3');
      h.textContent = `Informe ${etq.get(inf.id) || inf.ano || 's/a'}`;
      grupo.appendChild(h);
      if (data && data.bloques && data.bloques.length) {
        // El factor de potencia / tan δ de devanados se muestra CONDENSADO en su panel
        // dedicado (ADR-029/031/032); se excluye del detalle por informe para no
        // duplicarlo (ADR-036, corrige el sobre-retiro de ADR-035). El resto de bloques
        // del informe (bujes, relación, resistencia, aislamiento…) se conservan.
        const esTand = (b) => { const f = familiaMA(b); return !!f && f.key === 'tand'; };
        const datos = criteriosDe(data, inf);
        const sinTand = { ...datos, bloques: (datos.bloques || []).filter((b) => !esTand(b)) };
        if (sinTand.bloques.length) {
          const box = document.createElement('div');
          mountBloques(box, sinTand);
          grupo.appendChild(box);
        } else {
          grupo.appendChild(Object.assign(document.createElement('p'),
            { className: 'muted small', textContent: 'El factor de potencia / tan δ de este informe se aprecia en el panel condensado de arriba.' }));
        }
      } else {
        grupo.appendChild(Object.assign(document.createElement('p'),
          { className: 'muted small', textContent: 'La IA no produjo gráficas para este informe.' }));
      }
      if (admin) grupo.appendChild(panelDiagnostico(data, inf));
      detalle.appendChild(grupo);
    };
    mostrables.forEach((inf) => {
      const btn = document.createElement('button'); btn.type = 'button';
      btn.className = 'pe-fase-chip' + (inf.id === selId ? ' is-on' : '');
      btn.textContent = etq.get(inf.id) || String(inf.ano || 's/a');
      btn.title = `Ver detalle y tablas del informe ${etq.get(inf.id) || inf.ano || ''}`;
      btn.addEventListener('click', () => {
        selId = inf.id;
        [...selBar.querySelectorAll('.pe-fase-chip')].forEach((b) => b.classList.remove('is-on'));
        btn.classList.add('is-on');
        pintarDetalle();
      });
      selBar.appendChild(btn);
    });
    cont.appendChild(selBar);
    cont.appendChild(detalle);
    pintarDetalle();
  }

  // Vista MULTI-AÑO (cada prueba con todos los años superpuestos): se monta aquí
  // porque necesita las curvas ya cargadas en `state.bloquesCache`. El filtro de
  // año va POR PRUEBA (chips de la leyenda de cada gráfica), no un dropdown global
  // que dejaba años vacíos.
  montarMultiAno();

  // Scorecard. Con UN solo informe → derivado de la lectura IA (fiel, sin los
  // errores del mapeo rígido). Con VARIOS → se conserva la matriz canónica
  // multi-año (columnas por año = evolución, Etapa 3) ya renderizada en
  // renderInformesUI; no se sobreescribe.
  // El mismo informe vigente del KPI y de la tendencia, aunque se haya digitado a mano.
  const vigentes = informesVigentes([...ordenados].reverse());
  if (vigentes.length) {
    // Scorecard de la última jornada SIEMPRE arriba (aunque haya varios informes):
    // discrimina cada prueba — incluido el FP de bujes (C1) aparte del FP del
    // transformador. La evolución multi-año vive en la pestaña Tendencia.
    renderScorecard($('matrix'), vigentes);
  }
}

// Tira de metadata del informe (ensayo, ejecutante, instrumento, fecha).
const TIPOS_PRUEBA_LBL = {
  predictivo_completo: 'Mantenimiento predictivo (completo)',
  tan_delta: 'Tangente δ', drm_oltc: 'DRM · conmutador (OLTC)',
  resistencia_devanados: 'Resistencia de devanados', ttr: 'Relación de transformación',
  mixto: 'Ensayos mixtos'
};
function encabezadoInforme(inf) {
  if (!inf) return null;
  const id = inf.identidad || {};
  const config = (id.tensiones || id.grupo_conexion)
    ? [id.tensiones, id.grupo_conexion].filter(Boolean).join(' · ')
    : '';
  const campos = [
    ['Ensayo', TIPOS_PRUEBA_LBL[inf.tipo_prueba] || inf.tipo_prueba],
    ['Ejecutó', inf.ejecutante],
    ['Instrumento', inf.equipo],
    // Config del informe (trafo móvil: placa por despliegue, p.ej. "110/34.5/13.8 kV · YNyn0yn0").
    ['Config', config],
    ['Subestación', id.subestacion],
    ['Fecha', inf.fecha || (inf.ano ? String(inf.ano) : '')]
  ].filter(([, v]) => v);
  if (!campos.length) return null;
  const el = document.createElement('div');
  el.className = 'pe-informe-meta';
  el.innerHTML = campos.map(([k, v]) =>
    `<span class="pe-meta-item"><span class="pe-meta-k">${esc(k)}</span>${esc(v)}</span>`).join('');
  return el;
}

/* ─── Scorecard NORMATIVO (veredicto derivado de valores vs norma) ─── */
// El veredicto SIEMPRE sale de los valores medidos contra el criterio normativo
// (dominio), NUNCA de la calificación textual del laboratorio/IA. Solo se
// muestran las pruebas REALMENTE presentes (sin "OK" fantasma).
// Cada fila enseña lo que pide NETA y lo que pide IEEE por separado, con SU veredicto,
// y al final el resultado (el más estricto). Los criterios y las páginas salen del
// catálogo multi-norma; aquí solo está el rótulo de cada prueba (99 §285).
const FAMILIAS_SCORE = [
  { key: 'tand', label: 'Tan δ / FP · aislamiento del transformador',  ficha: '01-factor-potencia-aislamiento' },
  { key: 'bushing', label: 'Factor de potencia de bujes (C1)',  ficha: '02-factor-potencia-bujes' },
  { key: 'excitacion', label: 'Corriente de excitación',  ficha: '03-corriente-excitacion' },
  { key: 'relacion', label: 'Relación de transformación',  ficha: '04-relacion-transformacion' },
  { key: 'resistencia', label: 'Resistencia de devanados',  ficha: '05-resistencia-devanados' },
  { key: 'aislamiento', label: 'Resistencia de aislamiento (CC)',  ficha: '06-resistencia-aislamiento' },
  { key: 'nucleo', label: 'Aislamiento del núcleo',  ficha: '11-aislamiento-nucleo' },
  { key: 'reactancia', label: 'Reactancia de dispersión',  ficha: '12-reactancia-dispersion' },
  { key: 'collar', label: 'Collar caliente / pérdidas en bujes',  ficha: '07-collar-caliente' },
  { key: 'drm', label: 'DRM · conmutador (OLTC)',  ficha: '08-drm-conmutador' },
  // SFRA y DFR: pruebas que SIEMPRE se listan (aunque no se hayan hecho), a pedido
  // del director. Ni NETA ni IEEE les ponen un número que las apruebe: si el informe
  // trae el bloque, "Realizada · comparar…"; si no, "No realizada".
  { key: 'sfra', label: 'SFRA · respuesta en frecuencia',  ficha: '09-sfra-respuesta-frecuencia' },
  { key: 'dfr', label: 'DFR · espectroscopía dieléctrica',  ficha: '10-dfr-espectroscopia-dielectrica' }
];

// Lo que una persona corrigió de una prueba en «Editar datos»: «AT, AT/MT» o, si fue la
// prueba entera, «dato». Vacío si nadie la tocó.
const loCorregido = (inf, key) => { const f = filasCorregidas(inf, key); return !f.length ? '' : f.includes('') ? 'dato' : f.join(', '); };

// Lo corregido a mano manda, pero no calla lo que se leyó del PDF: si daba un resultado
// peor, se dice al lado. Así una corrección no esconde la falla de otra fila.
function peorEnPdf(inf, key, bloques, opts, estado) {
  if (!bloques.length) return '';
  const r = calificarPrueba(key, completarInforme({ ...inf, editados: [], sin_confirmar: {}, pdf: null }, bloques, opts.kvs), opts);
  return r.estado.nivel > Math.max(estado.nivel, ESTADOS.VERDE.nivel) ? ` (del PDF se leyó ${r.texto}: ${r.estado.etiqueta})` : '';
}

const AVISO_SIN_MARCA = 'Este informe se corrigió a mano antes de que el tablero guardara qué prueba se tocó: entre el valor guardado y el que se leyó del PDF cuenta el peor. Para que cuenten los tuyos, abre «Editar datos» y marca «Estos valores son los correctos».';

// Pruebas que se comparan, sin número que las apruebe ni en NETA ni en IEEE.
const COMPARA_CON = { sfra: 'comparar con la huella de referencia', dfr: 'comparar con el ensayo anterior', drm: 'comparar con el ensayo anterior' };

// Lo que un rótulo hizo tomar por referencia se nombra: si se interpretó mal, se ve.
function textoAparte(bloques, inf) {
  const partes = conAno(bloques, inf && inf.ano).map((b) => [b, noSonDeHoy(b)]).filter(([, r]) => r.length)
    .map(([b, r]) => `${b.titulo || familiaPrueba(b) || 'Bloque'}: ${r.map((x) => `«${x}»`).join(', ')}`);
  return partes.length ? `No se tomaron como medida de hoy, por lo que dice su rótulo (fábrica, otro ensayo, límite o factor) → ${partes.join(' · ')}. Si alguna sí es de hoy, corrige esa prueba en «Editar datos».` : '';
}

// Una fila del scorecard con varios informes del mismo día: manda el más estricto, cada
// norma enseña su peor resultado, y se dice de qué informe sale. `rango`: con veredicto,
// se compara, falta leer, no realizada.
const rangoFila = (f) => (f.estado.nivel >= 0 ? f.estado.nivel + 3 : f.estado === ESTADOS.COMPARATIVO ? 2 : f.texto === 'No realizada' ? 0 : 1);
function filaJornada(filas) {
  const orden = filas.slice().sort((a, b) => rangoFila(b) - rangoFila(a)), [peor] = orden;
  if (filas.length < 2 || rangoFila(peor) < 2) return peor;
  const conDato = orden.filter((f) => f.medida), sinLeer = filas.filter((f) => f.sinLeer);
  // Una corrección a mano que tapa una lectura peor se avisa aunque ese informe no mande.
  const iguales = orden.filter((f) => rangoFila(f) === rangoFila(peor) || /del PDF se leyó/.test(f.nota || ''));
  const cuerpos = peor.cuerpos.map((c, i) => conDato.map((f) => f.cuerpos[i]).reduce((a, b) => (b.estado.nivel > a.estado.nivel ? b : a), c));
  const dicho = new Map(); // el mismo resultado en dos informes se dice una vez
  for (const f of iguales) {
    const t = [f.texto === 'OK' ? '' : f.texto, (f.nota || '').replace(/^ · /, '')].filter(Boolean).join(' · ');
    dicho.set(t, new Set(dicho.get(t)).add(f.etiqueta));
  }
  const partes = [...dicho].map(([t, e]) => [t, [...e].filter(Boolean).join(' y ')].filter(Boolean).join(' · '));
  // El verde de uno no aprueba la prueba si falta leer otro del mismo día.
  const enDuda = peor.medida && peor.estado.nivel < ESTADOS.AMBAR.nivel && sinLeer.length > 0;
  if (enDuda) partes.push(`falta leer el detalle del informe · ${sinLeer.map((f) => f.etiqueta).join(' y ')}`);
  return { ...peor, cuerpos, estado: enDuda ? ESTADOS.AMBAR : peor.estado, texto: partes.join(' · '), nota: '' };
}

/** @param {Array} informes  los de la última jornada, con el vigente de primero */
function renderScorecard(cont, informes) {
  if (!cont) return;
  const etq = etiquetasInformes(state.informes);
  const mismoDia = informes.every((o) => mismaJornada(o, informes[0]));
  const conf = informes.map(configInforme), unica = (c) => mismoDia && c && conf.filter((o) => o === c).length === 1;
  const porInforme = informes.map((inf, i) => filasInforme(inf).map((f) => ({ ...f, etiqueta: unica(conf[i]) ? conf[i] : etq.get(inf.id), sinLeer: !!inf.sin_detalle })));
  const malo = maloSinRepetir(state.informes, (i) => opcionesNorma(kvsDeInforme(i)));
  const filas = FAMILIAS_SCORE.map((fam, i) => {
    const f = filaJornada(porInforme.map((l) => l[i])), m = malo.get(fam.key);
    // No se midió esta vez, y la última vez salió mal: se dice, y no deja la unidad en verde.
    if (!m) return f;
    const dia = etq.get(m.inf.id), fecha = /\d{4}/.test(dia) || m.inf.ano == null ? dia : `${dia} (${m.inf.ano})`;
    const texto = `${f.texto === 'OK' ? 'se midió sin dato con qué compararlo' : f.texto}${f.nota || ''} · sin repetición confirmada tras el informe ${fecha}: «${m.estado.etiqueta}»${m.enDuda ? ' (por confirmar)' : ''} · ${m.texto}`;
    return { ...f, estado: ESTADOS.AMBAR, texto, nota: '' };
  });
  const [inf] = informes, varios = informes.length > 1;
  const cap = `${varios ? `${!mismoDia ? 'Informes que cuentan' : /^(?!00)\d\d\/\d\d\/\d{4}/.test(etq.get(inf.id)) ? 'Informes del mismo día' : 'Informes sin el día en la fecha'} (${informes.map((i) => etq.get(i.id)).join(', ')}): en cada prueba cuenta el resultado más estricto. Cada` : `Informe ${inf.ano || 's/a'} · cada`} valor medido se compara por separado con NETA e IEEE; el resultado es el más estricto. No depende de la calificación del laboratorio. Las pruebas no realizadas se listan igual${malo.size ? '; si la última vez salieron mal, quedan en «vigilar» hasta que se repitan (criterio del tablero, no de norma)' : ''}.`;
  const body = filas.map((f) => {
    const contenido = (f.estado.nivel < 0
      ? esc(f.texto)
      : `${esc(f.estado.etiqueta)}${(f.texto && f.texto !== 'OK') ? ` · ${esc(f.texto)}` : ''}`) + esc(f.nota || '');
    // Botón a la ficha normativa de la prueba (`docs/pruebas/*.json`, ADR-067).
    const btnFicha = `<button type="button" class="pe-ficha-btn" data-ficha="${esc(f.ficha)}" `
      + 'title="Ver el criterio normativo de esta prueba">criterio</button>';
    return `<tr><td class="cfg">${esc(f.label)} ${btnFicha}</td>`
      + f.cuerpos.map((c) => `<td class="mn-celda" data-norma="${esc(c.id)}">${celdaCuerpoHtml(c, !!f.medida)}</td>`).join('')
      + `<td><span class="cellbox ${f.estado.clase}"><span class="dot ${f.estado.dot}"></span>${contenido}</span></td></tr>`;
  }).join('');
  const ths = ORDEN_CUERPOS.map((id) => `<th>${esc(CUERPOS[id].nombre)}<br><span class="mn-alc">${esc(CUERPOS[id].alcance)}</span></th>`).join('');
  const aparte = [...new Set(informes.map((o) => textoAparte((state.bloquesCache.get(o.id) || {}).bloques || [], o)).filter(Boolean))].join(' ');
  const solo = (i) => { const e = estadoInforme(i, opcionesNorma(kvsDeInforme(i))); return e.nivel >= 0 ? e.etiqueta : ''; };
  const avisos = [
    ...informesSinDia(state.informes).map((i) => `El informe ${etq.get(i.id)} no se cuenta aquí${solo(i) ? ` (por sí solo da «${solo(i)}»)` : ''}: su fecha no dice el día o no se entiende. Si es del mismo ensayo, escríbela completa en «Editar datos».`),
    ...state.informes.filter(anoNoCuadra).map((i) => `El informe ${etq.get(i.id)} está guardado con año ${i.ano}, y la fecha es la que decide cuál es el último: corrige el que esté mal en «Editar datos».`)
  ];
  cont.innerHTML = `<table class="mn-score"><thead><tr><th>Prueba</th>${ths}<th>Resultado</th></tr></thead><tbody>${body}</tbody></table>` +
    `<p class="muted small" style="margin-top:8px">${esc(cap)}</p>`
    + avisos.map((t) => `<p class="pe-aviso-mano">${esc(t)}</p>`).join('')
    + (aparte ? `<p class="muted small">${esc(aparte)}</p>` : '');
}

// Las filas del scorecard con UN informe.
function filasInforme(inf) {
  const data = state.bloquesCache.get(inf.id), bloques = (data && data.bloques) || [];
  const opts = opcionesNorma(kvsDeInforme(inf)); // tensiones del PROPIO informe (config móvil)
  const presentes = new Set(bloques.map((b) => familiaPrueba(b)));
  // Un libro que es SFRA (o DFR) por su nombre hizo esa prueba, aunque sus curvas no se lean.
  const especial = configInforme(inf).match(/^(SFRA|DFR)\b/i);
  if (especial) presentes.add(especial[1].toLowerCase());
  // SIEMPRE se listan TODAS las pruebas, cada una en su fila INDEPENDIENTE — el FP
  // de bujes (C1) separado del FP del transformador. Una prueba sin dato medido
  // NO se oculta ni se fusiona: se marca "No realizada" (su ausencia es señal,
  // independiente de si se hizo o no ese año). (Decisión del director; no tocar.)
  const nota = (key, texto = '', estado = ESTADOS.NEUTRAL) => {
    const c = loCorregido(inf, key);
    // El lector local (sin IA) leyó algo que nadie ha confirmado y el texto no lo dice ya.
    const duda = leidoSinConfirmar(inf, key) != null && !texto.includes('sin IA');
    return (c ? ` · ${c} corregido a mano${peorEnPdf(inf, key, bloques, opts, estado)}` : '') + (duda ? ' · leído sin IA, verifícalo' : '');
  };
  return FAMILIAS_SCORE.map((fam) => {
    const r = calificarPrueba(fam.key, inf, opts);
    const fila = { ...fam, cuerpos: r.cuerpos };
    if (r.estado.nivel >= 0) return { ...fila, estado: r.estado, texto: r.texto, nota: nota(fam.key, r.texto, r.estado), medida: true };
    // Sin veredicto de norma: se distingue «se hizo, y se compara» de «no se hizo».
    if (r.estado === ESTADOS.COMPARATIVO || presentes.has(fam.key)) {
      const dato = r.estado === ESTADOS.COMPARATIVO ? `${r.texto} · ` : '';
      const cierre = COMPARA_CON[fam.key] || 'el informe no trae el dato que la norma califica';
      return { ...fila, estado: ESTADOS.COMPARATIVO, texto: `Realizada · ${dato}${cierre}`, nota: nota(fam.key) };
    }
    // Sin IA el lector no lo encuentra todo: que no lo leyera no prueba que no se hizo.
    const sinIA = ['extraido', 'pendiente_extraccion'].includes(inf && inf.pdf && inf.pdf.estado);
    return { ...fila, estado: ESTADOS.NEUTRAL, texto: inf && inf.sin_detalle ? 'Falta leer el detalle del informe' : sinIA ? 'No realizada, o no se pudo leer del PDF: compruébalo' : 'No realizada' };
  });
}

/**
 * Panel admin "Interpretación de la IA" (ADR-007): resumen de conteos + modelo
 * + tokens + el JSON crudo (mediciones + bloques) colapsable, con botón para
 * copiarlo. Es el ojo del diagnóstico: deja VER qué interpretó Claude vs lo
 * que se graficó, y exportarlo para compartir.
 */
function panelDiagnostico(data, inf) {
  const r = data.resumen || {};
  const u = data.usage || {};
  const chips = [
    ['tan δ', r.n_tand], ['exc. fases', r.n_excitacion_fases], ['relación', r.n_relacion],
    ['resist.', r.n_resistencia], ['aislam.', r.n_aislamiento], ['bujes', r.n_bujes],
    ['DRM', r.drm ? '✓' : 0], ['bloques', r.n_bloques], ['series', r.n_series], ['puntos', r.n_puntos]
  ].map(([k, v]) => `<span class="pe-diag-chip${(v === 0 || v == null) ? ' is-zero' : ''}">${k}: ${v == null ? '—' : v}</span>`).join('');
  const crudo = { resumen: data.resumen, modelo: data.modelo, usage: data.usage, mediciones: data.mediciones_raw, bloques: data.bloques };
  const json = JSON.stringify(crudo, null, 2);
  const det = document.createElement('details');
  det.className = 'pe-diag';
  det.innerHTML =
    `<summary>Interpretación de la IA (cruda) · ${esc(data.modelo || 's/modelo')} · ` +
    `in ${u.input || 0} / out ${u.output || 0} tok</summary>` +
    `<div class="pe-diag-chips">${chips}</div>` +
    `<div class="pe-diag-bar"><button type="button" class="btn btn-ghost btn-sm" data-diag-copy>Copiar JSON</button></div>` +
    `<pre class="pe-diag-json">${esc(json)}</pre>`;
  const btn = det.querySelector('[data-diag-copy]');
  if (btn) btn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(json); toast('Interpretación copiada al portapapeles.'); }
    catch { toast('No se pudo copiar (revisa permisos del navegador).', 'warn'); }
  });
  return det;
}

function escucharInformes(unidadId) {
  if (state.unsubInformes) { state.unsubInformes(); state.unsubInformes = null; }
  state.unsubInformes = suscribirInformes(
    unidadId,
    (informes) => renderInformesUI(mergeInformes(unidadId, informes)),
    (err) => {
      console.warn('[pruebas-electricas] informes', err);
      renderInformesUI(mergeInformes(unidadId, []));
    }
  );
}

function seleccionarUnidad(u) {
  state.unidadActiva = u;
  state.bloquesCache.clear(); // cache de bloques es por unidad: invalida al cambiar
  state.sinLeer.clear();
  montarMultiAno();           // y se limpian las gráficas de la unidad anterior
  marcarLibroActivo();
  // Sin libro seleccionado el tablero no muestra datos (solo el estado vacío).
  const scope = $('tablero-scope');
  if (scope) scope.classList.toggle('is-empty', !u);
  if (!u) { renderVacioSeleccion(); pintarParque(); return; }
  // Hub del libro abierto en la Biblioteca (acceso a tablero/tendencia + informes/PDF).
  const libro = $('biblioteca-libro');
  if (libro) libro.hidden = false;
  const blSerie = $('bl-serie');
  if (blSerie) blSerie.textContent = u.serie || u.id || '—';
  renderIdentidad(u);
  renderNomenclatura(u);
  escucharInformes(u.id || u.serie);
}

/* ─── Estado vacío: nada se ilustra hasta elegir una serie ────── */
// Todo el interior del módulo (matriz, identidad, tablas, gráficas e
// historial) se deriva de una unidad. Sin serie seleccionada se muestra
// un prompt en cada contenedor y se resetean los KPIs por unidad.
function renderVacioSeleccion() {
  if (state.unsubInformes) { state.unsubInformes(); state.unsubInformes = null; }
  state.informes = [];
  const prompt = '<p class="muted small">Selecciona un número de serie para ilustrar esta sección.</p>';
  // Contenedores con prompt explícito (las secciones de detalle rígidas se
  // retiraron; el cuerpo del informe son los bloques).
  ['matrix', 'idgrid', 'reportlist'].forEach((id) => {
    const el = $(id); if (el) el.innerHTML = prompt;
  });
  if ($('bloques-cont')) {
    $('bloques-cont').innerHTML = '<p class="muted small">Selecciona una serie para ver su análisis detallado.</p>';
  }
  if ($('kpi-informes')) $('kpi-informes').textContent = '—';
  pintarKpiEstado('—', '', '');
  // Oculta el hub del libro abierto (no hay unidad seleccionada).
  const libro = $('biblioteca-libro');
  if (libro) libro.hidden = true;
  if ($('tendencia-serie')) $('tendencia-serie').textContent = '';
  if ($('tendencia-cont')) $('tendencia-cont').innerHTML = '<p class="muted small">Selecciona un transformador en la tabla de arriba para ver su tendencia.</p>';
}

/* ─── Borrado de informes (delegación sobre #reportlist) ──────── */

// Elimina una lista de informes en secuencia y reporta el resultado.
async function borrarVarios(unidadId, ids) {
  let ok = 0;
  for (const id of ids) {
    try { await eliminarInforme(unidadId, id); ok += 1; }
    catch (err) { console.error('[pruebas-electricas] eliminarInforme', id, err); }
  }
  return ok;
}

async function onClickReportlist(ev) {
  const u = state.unidadActiva || {};
  const unidadId = u.id || u.serie;
  if (!unidadId) return;
  const serieTxt = u.serie || unidadId;
  const rl = $('reportlist');

  // ── "Seleccionar todos" ──
  const selAll = ev.target.closest('[data-sel-all]');
  if (selAll) {
    const marcado = selAll.checked;
    rl.querySelectorAll('.pe-chk').forEach((c) => { c.checked = marcado; });
    return;
  }

  // ── "Eliminar todos" ──
  const allBtn = ev.target.closest('[data-del-all]');
  if (allBtn) {
    // Los informes base (_seed) son de solo lectura: no se eliminan.
    const eliminables = (state.informes || []).filter((i) => !i._seed && i.id);
    const total = eliminables.length;
    if (!total) return toast('No hay informes eliminables (los base son de solo lectura).', 'warn');
    if (!window.confirm(`¿Eliminar TODOS los ${total} informes de la serie ${serieTxt}?\n` +
        `Esta acción no se puede deshacer.`)) return;
    allBtn.disabled = true;
    allBtn.textContent = 'Eliminando…';
    const ids = eliminables.map((i) => i.id);
    const ok = await borrarVarios(unidadId, ids);
    toast(`${ok} de ${ids.length} informe(s) eliminado(s).`, ok === ids.length ? undefined : 'warn');
    // onSnapshot refresca la tabla sola.
    return;
  }

  // ── "Eliminar seleccionados" ──
  const selBtn = ev.target.closest('[data-del-sel]');
  if (selBtn) {
    const ids = Array.from(rl.querySelectorAll('.pe-chk:checked'))
      .map((c) => c.getAttribute('data-sel')).filter(Boolean);
    if (!ids.length) return toast('Marca al menos un informe.', 'warn');
    if (!window.confirm(`¿Eliminar ${ids.length} informe(s) seleccionado(s) de la serie ${serieTxt}?\n` +
        `Esta acción no se puede deshacer.`)) return;
    selBtn.disabled = true;
    selBtn.textContent = 'Eliminando…';
    const ok = await borrarVarios(unidadId, ids);
    toast(`${ok} de ${ids.length} informe(s) eliminado(s).`, ok === ids.length ? undefined : 'warn');
    return;
  }


  // ── Editar datos (captura manual de valores leídos del PDF) ──
  const ed = ev.target.closest('[data-edit]');
  if (ed) {
    const informeId = ed.getAttribute('data-edit');
    const inf = (state.informes || []).find((i) => i.id === informeId);
    if (!inf) return toast('No se encontró el informe a editar.', 'warn');
    if (inf._seed) return toast('Los informes base son de solo lectura.', 'warn');
    openEditor(unidadId, inf);
    return;
  }

  // ── Borrado uno a uno (botón por fila) ──
  const btn = ev.target.closest('[data-del]');
  if (!btn) return;
  const informeId = btn.getAttribute('data-del');
  const ano = btn.getAttribute('data-ano') || '';
  if (!informeId) return;
  if (!window.confirm(`¿Eliminar el informe ${ano} de la serie ${serieTxt}?\n` +
      `Esta acción no se puede deshacer.`)) return;
  btn.disabled = true;
  btn.textContent = 'Eliminando…';
  try {
    await eliminarInforme(unidadId, informeId);
    toast(`Informe ${ano} eliminado.`);
    // La suscripción onSnapshot refresca la tabla sola.
  } catch (err) {
    console.error('[pruebas-electricas] eliminarInforme', err);
    btn.disabled = false;
    btn.textContent = '🗑 Eliminar';
    toast('No se pudo eliminar el informe.', 'warn');
  }
}

/* ─── Arranque ────────────────────────────────────────────────── */

// Re-sincroniza el render con la serie elegida en el <select>: si la
// serie activa sigue en el parque la mantiene; si no, vuelve al vacío.
// NO auto-selecciona ninguna unidad: nada se ilustra hasta que el
// usuario elige una serie.
function sincronizarSeleccion() {
  if (!state.unidadActiva) { seleccionarUnidad(null); return; }
  const k = state.unidadActiva.id || state.unidadActiva.serie;
  const actual = state.unidades.find((u) => (u.id || u.serie) === k);
  seleccionarUnidad(actual || null);
}

// Llena la tabla "Criterios de calificación" (Ensayo | Fórmula | NETA | IEEE) desde
// el dominio normativo — fuente única, no HTML estático.
function renderCriteriosNorma() {
  const tb = $('criterios-norma-tbody');
  if (!tb) return;
  tb.innerHTML = FAMILIAS_SCORE.map((fam) => {
    const c = CRITERIOS_NORMA[fam.key];
    const cuerpos = segmentarPorCuerpo(evaluarMultiNorma(fam.key, null));
    return `<tr><td>${esc(fam.label)}</td><td class="muted small">${esc((c && c.formula) || '—')}</td>`
      + cuerpos.map((n) => `<td class="mn-celda">${criteriosPorNormaHtml([n], { conVeredicto: false })}</td>`).join('') + '</tr>';
  }).join('');
}

function arrancar() {
  renderCriteriosNorma();
  const rl = $('reportlist');
  if (rl) rl.addEventListener('click', onClickReportlist);
  // Narrativa de tendencia (F3): botón on-demand, delegado en el contenedor
  // (se re-crea en cada render de la pestaña Tendencia).
  const tc = $('tendencia-cont');
  if (tc) tc.addEventListener('click', (e) => {
    if (e.target.closest('#btn-narrar')) onGenerarNarrativa();
  });
  // El parque se lee al abrir la pestaña Tendencia, no antes: son varias lecturas por unidad.
  const pt = $('tendencia-parque'), panel = document.querySelector('[data-tab-panel="tendencia"]');
  if ($('tendencia-umbrales')) $('tendencia-umbrales').innerHTML = umbralesHtml();
  if (pt) {
    pt.addEventListener('click', onClickParqueTendencia);
    pt.addEventListener('change', (e) => {
      const f = e.target.closest('[data-tv-f]');
      if (!f) return;
      parque.filtro[f.getAttribute('data-tv-f')] = f.value;
      pintarParque();
    });
  }
  if (panel) {
    panel.addEventListener('sgm:tab:show', abrirParque);
    if (!panel.hidden) abrirParque(); // la página se abrió directo en esta pestaña
  }
  // Hub del libro abierto: botones "Ver tablero / Ver tendencia".
  const libro = $('biblioteca-libro');
  if (libro) libro.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-goto]');
    if (btn) irATab(btn.getAttribute('data-goto'));
  });
  const pg = $('parque-grid');
  if (pg) pg.addEventListener('click', onClickParque);
  // La "X" de eliminar libros (y los borrados por informe) dependen de
  // esAdmin() → window.__sgmSession, que el session-guard resuelve de forma
  // ASÍNCRONA (auth + fetch del perfil). Si el snapshot de unidades renderiza
  // ANTES de que el rol esté listo, la X no aparece (intermitencia por
  // carrera). Al resolverse la sesión, re-render para que esAdmin() ya sea
  // verdadero. Si la sesión ya estaba lista, el primer render ya mostró la X.
  window.addEventListener('sgm:session-ready', () => {
    renderParqueGrid(state.unidades);
    if (state.unidadActiva) renderInformesUI(state.informes);
  });
  // Campo único de "Número de serie": digitable, no seleccionable. Filtra
  // los libros de la biblioteca en vivo y, al coincidir con una unidad,
  // abre su tablero. No usa <select> ni <datalist> (CLAUDE.md §0.1.2.12).
  const inp = $('serieInput');
  if (inp) {
    inp.addEventListener('input', () => {
      state.filtroBiblioteca = inp.value || '';
      renderParqueGrid(state.unidades);
      // Coincidencia exacta con una serie → selecciona esa unidad en vivo.
      const v = norm(inp.value).trim();
      const u = v
        ? state.unidades.find((x) => norm(x.serie || x.id).trim() === v)
        : null;
      seleccionarUnidad(u || null);
    });
    // Enter: si hay una única coincidencia, ábrela directo en el tablero.
    inp.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const hits = filtrarUnidades(state.unidades);
      if (hits.length === 1) {
        const u = hits[0];
        inp.value = u.serie || u.id;
        seleccionarUnidad(u);
        irAlTablero();
      }
    });
  }
  suscribirUnidades(
    (unidades) => {
      state.unidades = mergeUnidades(unidades);
      renderParqueGrid(state.unidades);
      refrescarKpisParque();
      sincronizarSeleccion();
      cargarParque();
    },
    (err) => {
      console.warn('[pruebas-electricas] unidades', err);
      // Sin backend solo queda el seed: la unidad base con sus 3 informes
      // históricos como punto de partida de la tendencia.
      state.unidades = mergeUnidades([]);
      renderParqueGrid(state.unidades);
      refrescarKpisParque();
      sincronizarSeleccion();
      cargarParque();
    }
  );
}

/* ══════════════════════════════════════════════════════════════
   Modal de carga de informe (serie → PDFs+año → confirmar)
   ──────────────────────────────────────────────────────────────
   Soporta VARIOS informes en una sola sesión: el paso 1 fija la
   serie (común a todos), el paso 2 adjunta N PDFs y a cada uno se
   le asigna su año (el año discrimina cada informe), y el paso 3
   confirma y almacena todos secuencialmente.
   ══════════════════════════════════════════════════════════════ */

// item: { id, file, ano, textoPdf }
// Modelos de IA disponibles para la extracción (cascada). El valor debe
// coincidir con la allowlist de la Cloud Function extraerPruebasElectricasIA.
const MODELOS_IA = [
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6 · equilibrado (recomendado)' },
  { id: 'claude-opus-4-7',   label: 'Opus 4.7 · máxima precisión (PDFs difíciles)' },
  { id: 'claude-haiku-4-5',  label: 'Haiku 4.5 · rápido y económico' }
];
const UP = { step: 1, serie: '', items: [], store: true, usarIA: true, modelId: 'claude-sonnet-4-6' };
let _itemSeq = 0;

function toast(msg, kind) {
  const t = $('toast');
  if (!t) return;
  t.className = 'pe-toast' + (kind ? ' ' + kind : '');
  t.innerHTML = `<span class="tk">${kind === 'warn' ? '⚠' : '✓'}</span><span>${esc(msg)}</span>`;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3600);
}

function setStepbar() {
  ['sb1', 'sb2', 'sb3'].forEach((id, i) => {
    const el = $(id);
    if (!el) return;
    el.className = 'sbi' + (UP.step === i + 1 ? ' act' : (UP.step > i + 1 ? ' done' : ''));
  });
}

function openUpload() {
  UP.step = 1;
  // La carga se asocia a la serie indicada en el campo "Número de serie";
  // si está vacío, cae a la unidad abierta (si la hay).
  const tecleada = ($('serieInput') && $('serieInput').value.trim()) || '';
  UP.serie = tecleada || (state.unidadActiva && state.unidadActiva.serie) || '';
  UP.items = [];
  _itemSeq = 0;
  const ov = $('ov');
  if (ov) ov.classList.add('on');
  renderModal();
}

/* ¿Todos los ítems tienen un año válido y terminaron de leerse? */
function itemsListos() {
  return UP.items.length > 0 &&
    UP.items.every((it) => !it.leyendo &&
      Number.isInteger(it.ano) && it.ano >= 1950 && it.ano <= 2100);
}

function closeUpload() {
  const ov = $('ov');
  if (ov) ov.classList.remove('on');
  liberarOCR();
}

function renderModal() {
  setStepbar();
  const body = $('mBody');
  const title = $('mTitle');
  if (!body) return;
  if (UP.step === 1) {
    if (title) title.textContent = 'Cargar informes · serie';
    body.innerHTML =
      `<div class="flbl">Número de serie de la unidad</div>` +
      `<input class="inp" id="serIn" value="${esc(UP.serie)}" placeholder="173523-15510">` +
      `<p class="muted small" style="margin-top:10px">La serie es común a todos los informes que adjuntes. ` +
      `En el siguiente paso podrás añadir varios PDF, cada uno con su propio año.</p>` +
      `<div class="mfoot">` +
      `<button class="btn btn-ghost" id="mCancel">Cancelar</button>` +
      `<button class="btn btn-primary" id="mNext1">Continuar</button></div>`;
    $('mCancel').onclick = closeUpload;
    $('mNext1').onclick = async () => {
      UP.serie = $('serIn').value.trim();
      if (!UP.serie) return toast('Ingresa el número de serie.', 'warn');
      // Materializa el doc padre de la unidad (docId = serie) en cuanto
      // se confirma la serie. Un padre con solo subcolección es
      // "fantasma" en Firestore y NO aparece en suscribirUnidades; al
      // hacer merge aquí, cualquier informe ya cargado bajo esta serie
      // (p. ej. los previos a este arreglo) emerge en tiempo real.
      if (isReady()) {
        try { await guardarUnidad({ serie: UP.serie }); }
        catch (e) { console.warn('[pruebas] no se pudo materializar la unidad:', e); }
      }
      UP.step = 2; renderModal();
    };
  } else if (UP.step === 2) {
    if (title) title.textContent = 'Cargar informes · PDF y año';
    const faltanAno = UP.items.some((it) => it.ano == null);
    const lista = UP.items.map((it) => {
      const anoVal = it.ano == null ? '' : it.ano;
      const flag = it.ano == null ? ' fi-falta' : '';
      const icono = esImagen(it.file) ? '🖼️' : '📄';
      return `<div class="fitem${flag}" data-id="${it.id}">` +
        `<span class="fi-doc">${icono}</span>` +
        `<span class="fi-name" title="${esc(it.file.name)}">${esc(it.file.name)}` +
        `<span class="fi-status" data-status="${it.id}">${esc(it.estado || '')}</span></span>` +
        `<input class="fi-ano" type="number" min="1950" max="2100" ` +
        `data-id="${it.id}" value="${anoVal}" placeholder="Año">` +
        `<button class="fi-del" data-id="${it.id}" title="Quitar">✕</button></div>`;
    }).join('');
    const hint = UP.items.length
      ? `<p class="muted small" style="margin:2px 0 10px">El año se detecta automáticamente del informe; ` +
        (faltanAno
          ? `escribe el año de los que aparecen resaltados.</p>`
          : `puedes corregirlo si hace falta.</p>`)
      : '';
    body.innerHTML =
      `<div class="drop" id="drop">Arrastra uno o varios informes (PDF o imagen) aquí o haz clic para elegirlos</div>` +
      `<input type="file" id="fileIn" accept="application/pdf,image/*" multiple style="display:none">` +
      (UP.items.length
        ? hint + `<div class="flist">${lista}</div>`
        : `<p class="muted small" style="margin-top:10px">Aún no has adjuntado informes.</p>`) +
      `<div class="mfoot">` +
      `<button class="btn btn-ghost" id="mBack2">Atrás</button>` +
      `<button class="btn btn-primary" id="mNext2"${itemsListos() ? '' : ' disabled'}>Continuar</button></div>`;
    const drop = $('drop'); const fileIn = $('fileIn');
    drop.onclick = () => fileIn.click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('drag'); };
    drop.ondragleave = () => drop.classList.remove('drag');
    drop.ondrop = (e) => {
      e.preventDefault(); drop.classList.remove('drag');
      agregarArchivos(e.dataTransfer.files);
    };
    fileIn.onchange = () => { agregarArchivos(fileIn.files); };
    body.querySelectorAll('.fi-ano').forEach((inp) => {
      inp.onchange = inp.oninput = () => {
        const it = UP.items.find((x) => x.id === Number(inp.dataset.id));
        if (it) it.ano = parseInt(inp.value, 10) || null;
        const nx = $('mNext2'); if (nx) nx.disabled = !itemsListos();
      };
    });
    body.querySelectorAll('.fi-del').forEach((btn) => {
      btn.onclick = () => {
        UP.items = UP.items.filter((x) => x.id !== Number(btn.dataset.id));
        renderModal();
      };
    });
    $('mBack2').onclick = () => { UP.step = 1; renderModal(); };
    $('mNext2').onclick = () => { if (itemsListos()) { UP.step = 3; renderModal(); } };
  } else {
    if (title) title.textContent = 'Cargar informes · confirmar';
    const filas = UP.items
      .slice().sort((a, b) => (a.ano || 0) - (b.ano || 0))
      .map((it) => {
        const chk = confirmarSerie(UP.serie, it.textoPdf);
        const verdict = !it.textoPdf
          ? `<span class="verdict wn"><span>⚠</span><span>Serie no verificada</span></span>`
          : chk.coincide
            ? `<span class="verdict gd"><span>✓</span><span>Serie coincide</span></span>`
            : `<span class="verdict bd"><span>✕</span><span>Serie NO hallada</span></span>`;
        return `<div class="crow">` +
          `<span class="cr-ano">${esc(it.ano)}</span>` +
          `<span class="cr-name" title="${esc(it.file.name)}">${esc(it.file.name)}</span>` +
          verdict + `</div>`;
      }).join('');
    body.innerHTML =
      `<div class="cmp" style="grid-template-columns:1fr">` +
      `<div class="cbox"><div class="ch">Serie ingresada</div><div class="cv">${esc(UP.serie)}</div></div></div>` +
      `<div class="flbl" style="margin-top:12px">Informes a almacenar (${UP.items.length})</div>` +
      `<div class="clist">${filas}</div>` +
      `<label class="chk"><input type="checkbox" id="store" ${UP.store ? 'checked' : ''}>` +
      `<span>Almacenar los informes y sus PDF originales (si Firebase está activo).</span></label>` +
      `<label class="chk"><input type="checkbox" id="usarIA" ${UP.usarIA ? 'checked' : ''}>` +
      `<span>Extraer las mediciones con IA (lee el PDF completo). Si falla o no hay saldo, se usa el lector local.</span></label>` +
      `<div class="flbl" id="iaModeloWrap" style="margin-top:10px${UP.usarIA ? '' : ';display:none'}">Modelo de IA` +
      `<select class="inp" id="iaModelo" style="margin-top:6px">` +
      MODELOS_IA.map((m) => `<option value="${m.id}"${m.id === UP.modelId ? ' selected' : ''}>${esc(m.label)}</option>`).join('') +
      `</select></div>` +
      `<label class="chk"><input type="checkbox" id="chk">` +
      `<span>Confirmo que los datos son correctos.</span></label>` +
      `<div class="mfoot">` +
      `<button class="btn btn-ghost" id="mBack3">Atrás</button>` +
      `<button class="btn btn-primary" id="mStore" disabled>Almacenar</button></div>`;
    $('store').onchange = (e) => { UP.store = e.target.checked; };
    $('usarIA').onchange = (e) => {
      UP.usarIA = e.target.checked;
      const w = $('iaModeloWrap'); if (w) w.style.display = UP.usarIA ? '' : 'none';
    };
    $('iaModelo').onchange = (e) => { UP.modelId = e.target.value; };
    $('chk').onchange = (e) => { $('mStore').disabled = !e.target.checked; };
    $('mBack3').onclick = () => { UP.step = 2; renderModal(); };
    $('mStore').onclick = storeReport;
  }
}

const RE_IMG = /^image\//;
function esImagen(file) { return !!file && RE_IMG.test(file.type || ''); }
function esPdf(file) { return !!file && file.type === 'application/pdf'; }

// Deduce el MIME por la extensión del nombre. Los informes subidos
// antes del fix de contentType quedaron como application/octet-stream
// en Storage, así que el blob descargado no se puede enrutar por su
// .type: la extensión del archivo manda para reprocesar.
function mimePorNombre(nombre) {
  const ext = String(nombre || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  switch (ext && ext[1]) {
    case 'pdf': return 'application/pdf';
    case 'png': return 'image/png';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'webp': return 'image/webp';
    case 'gif': return 'image/gif';
    case 'bmp': return 'image/bmp';
    case 'tif': case 'tiff': return 'image/tiff';
    default: return '';
  }
}

/* Añade uno o varios archivos a UP.items (PDF o imagen) y extrae el
   texto de cada uno en segundo plano (capa de texto o, si el documento
   es un escaneo, OCR) para confirmar la serie y deducir el año. */
function agregarArchivos(fileList) {
  const archivos = Array.from(fileList || [])
    .filter((f) => esPdf(f) || esImagen(f));
  if (!archivos.length) {
    toast('Adjunta informes en PDF o imagen.', 'warn');
    return;
  }
  archivos.forEach((file) => {
    // Año deducido del nombre de archivo (determinista) antes de leer.
    const porNombre = detectarAno({ filename: file.name });
    const item = {
      id: ++_itemSeq, file, ano: porNombre.ano,
      textoPdf: '', leyendo: true, ocr: false, estado: 'En cola…'
    };
    UP.items.push(item);
    extraerTexto(item);
  });
  renderModal();
}

/* Un informe escaneado (imagen sin capa de texto) deja una capa de
   texto vacía o casi vacía. Si pdf.js devuelve menos de ~60 caracteres
   alfanuméricos en todo el documento, lo tratamos como escaneo y
   pasamos a OCR. */
function textoEsPobre(texto) {
  const alfa = String(texto || '').replace(/[^0-9a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/g, '');
  return alfa.length < 60;
}

/* Refresca el rótulo de estado de un item sin re-renderizar todo el
   modal (el re-render perdería el foco de los inputs de año). */
function setItemEstado(item, txt) {
  item.estado = txt;
  if (UP.step !== 2) return;
  const node = document.querySelector(`[data-status="${item.id}"]`);
  if (node) node.textContent = txt;
}

/* ─── OCR (Tesseract.js) · carga perezosa desde CDN ───────────────
   Solo se descarga la primera vez que un informe lo necesita (un
   escaneo o una imagen). El worker se reutiliza entre informes y se
   libera al cerrar el modal. */
let _tessPromise = null;
let _ocrWorker = null;

function cargarTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (_tessPromise) return _tessPromise;
  _tessPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
    s.onload = () => resolve(window.Tesseract);
    s.onerror = () => reject(new Error('No se pudo cargar el motor OCR.'));
    document.head.appendChild(s);
  });
  return _tessPromise;
}

async function obtenerWorkerOCR() {
  if (_ocrWorker) return _ocrWorker;
  const Tesseract = await cargarTesseract();
  // 'spa' = español (los informes son en español); incluye números.
  _ocrWorker = await Tesseract.createWorker('spa');
  return _ocrWorker;
}

function liberarOCR() {
  if (_ocrWorker) {
    try { _ocrWorker.terminate(); } catch (_) { /* noop */ }
    _ocrWorker = null;
  }
}

/* Acota una lectura a un tope de tiempo. Un escaneo pesado (descarga
   del motor OCR ~15 MB + reconocimiento de hasta 30 páginas) puede
   tardar muchos minutos; sin este tope el botón "Reprocesando…" se
   queda colgado para siempre. Al vencer libera el worker y rechaza
   con un mensaje accionable que el catch del handler muestra. */
function conTiempoLimite(promesa, ms, mensaje) {
  let id;
  const limite = new Promise((_, reject) => {
    id = setTimeout(() => {
      liberarOCR();
      reject(new Error(mensaje || `lectura agotada (${Math.round(ms / 1000)} s)`));
    }, ms);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(id));
}

/* Renderiza una página pdf.js a un canvas para alimentar el OCR. La
   escala ~2.2 sube la resolución efectiva: el texto pequeño de las
   tablas de medición se reconoce mucho mejor que a escala 1. */
async function paginaACanvas(page, escala = 2.2) {
  const viewport = page.getViewport({ scale: escala });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

async function ocrPaginasPdf(pdf, setEstado) {
  const worker = await obtenerWorkerOCR();
  let texto = '';
  const maxPag = Math.min(pdf.numPages, 30);
  for (let i = 1; i <= maxPag; i++) {
    setEstado(`Leyendo escaneo (OCR) · página ${i} de ${maxPag}…`);
    const page = await pdf.getPage(i);
    const canvas = await paginaACanvas(page);
    const { data } = await worker.recognize(canvas);
    texto += ' ' + (data.text || '');
    // Liberar el canvas grande lo antes posible.
    canvas.width = canvas.height = 0;
  }
  return texto;
}

async function ocrImagenBlob(file, setEstado) {
  const worker = await obtenerWorkerOCR();
  setEstado('Leyendo imagen (OCR)…');
  const url = URL.createObjectURL(file);
  try {
    const { data } = await worker.recognize(url);
    return data.text || '';
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* Lee el texto de un archivo (File o Blob descargado de Storage) para
   confirmar la serie, deducir el año y alimentar al extractor de
   mediciones. Estrategia común a la carga y al reprocesado:
   1. PDF con capa de texto → pdf.js (rápido, exacto).
   2. PDF escaneado (capa de texto pobre) → OCR de cada página.
   3. Imagen (jpg/png/…) → OCR directo.
   El extractor de mediciones es conservador (rótulo + rango + ancla
   "%"): aun con ruido de OCR, prefiere dejar un valor vacío antes que
   asignar uno equivocado, así cada prueba mantiene su dato correcto.
   Devuelve { texto, ocr }. */
async function leerTextoArchivo(file, setEstado) {
  const aviso = setEstado || (() => {});
  let texto = '';
  let ocr = false;
  const tipo = (file && file.type) || '';
  // pdf.js se carga bajo demanda (módulo ES desde 4.x). `cargarPdfJs` es
  // idempotente: si la página ya lo cargó al abrir, devuelve lo mismo.
  const pdfjs = tipo === 'application/pdf'
    ? (window.pdfjsLib || await cargarPdfJs())
    : null;
  if (tipo === 'application/pdf' && pdfjs) {
    aviso('Leyendo PDF…');
    const buf = await file.arrayBuffer();
    // cMaps + standard fonts del MISMO origen y versión que el build: sin
    // esto pdf.js emite "fetchStandardFontData failed (FoxitSymbol.pfb)" y
    // puede perder glifos de fuentes embebidas al extraer texto.
    const pdf = await pdfjs.getDocument({
      data: buf,
      cMapUrl: PDFJS_CMAP_URL,
      cMapPacked: true,
      standardFontDataUrl: PDFJS_FONTS_URL,
      ...PDFJS_OPCIONES_SEGURAS
    }).promise;
    // Las mediciones (tan δ, excitación, etc.) viven en páginas
    // intermedias (4–8 típicamente); leer todo el informe acotado.
    const maxPag = Math.min(pdf.numPages, 30);
    for (let i = 1; i <= maxPag; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      texto += ' ' + tc.items.map((it) => it.str).join(' ');
    }
    if (textoEsPobre(texto)) {
      ocr = true;
      texto = await ocrPaginasPdf(pdf, aviso);
    }
  } else if (RE_IMG.test(tipo)) {
    ocr = true;
    texto = await ocrImagenBlob(file, aviso);
  }
  return { texto, ocr };
}

async function extraerTexto(item) {
  try {
    const { texto, ocr } = await conTiempoLimite(
      leerTextoArchivo(item.file, (t) => setItemEstado(item, t)),
      120000,
      'lectura agotada (2 min)'
    );
    item.textoPdf = texto;
    item.ocr = ocr;
  } catch (err) {
    console.warn('[pruebas-electricas] no se pudo extraer texto del informe', err);
  }
  // Si el nombre no dio año, intentar deducirlo del contenido leído.
  if (item.ano == null) {
    const det = detectarAno({ texto: item.textoPdf, filename: item.file.name });
    item.ano = det.ano;
  }
  item.leyendo = false;
  if (item.textoPdf && !textoEsPobre(item.textoPdf)) {
    setItemEstado(item, item.ocr ? 'Leído por OCR ✓' : 'Texto extraído ✓');
  } else {
    setItemEstado(item, 'Sin texto legible · se asignará la serie indicada');
  }
  if (UP.step === 2) renderModal();
}

// Deriva la métrica canónica de bujes desde los bloques de la IA (el FP de bujes
// vive en el bloque "bushing", no en las mediciones canónicas): peor tan δ
// medido + peor ΔC1 vs placa (capacitancia). Devuelve null si no hay bloque.
// Busca un informe YA existente de la unidad que sea "el mismo": por FECHA exacta
// (dd/mm/aaaa, ignorando espacios) y, si el nuevo no trae fecha, por AÑO. Devuelve
// el informe existente o null. Dos ensayos de fechas distintas del mismo año NO
// colapsan (sólo se igualan por fecha exacta).
function fechaKey(s) { return String(s == null ? '' : s).replace(/\s/g, ''); }
function buscarInformeExistente(lista, fecha, ano) {
  const fk = fechaKey(fecha);
  if (fk) return (lista || []).find((e) => fechaKey(e.fecha) === fk) || null;
  if (ano != null) return (lista || []).find((e) => e.ano === ano) || null;
  return null;
}

// El modal de previsualización al colisionar por fecha vive en su propio módulo
// (ui/pruebas/modal-upsert.js) → testeable y reusable (ADR-021/030).

async function storeReport() {
  // Dedupe de serie: si ya existe un libro cuya serie NORMALIZADA coincide con
  // la tecleada (mismo transformador escrito con otro formato de guiones/espacios),
  // se reutiliza su docId existente → los informes se agrupan en el MISMO libro y
  // la tendencia no se parte en dos. Si no hay match, se usa la serie tal cual.
  const claveSerie = normalizarSerie(UP.serie);
  const existente = (state.unidades || []).find(
    (u) => normalizarSerie(u.serie || u.id) === claveSerie
  );
  const unidadId = (existente && (existente.serie || existente.id)) || UP.serie;
  const body = $('mBody');
  const total = UP.items.length;
  const procHtml = (i) => `<div class="proc"><div class="spin"></div>` +
    `<div class="bigp">Procesando…</div>` +
    `<p class="muted small">Guardando informe ${i} de ${total} de ${esc(UP.serie)}.</p></div>`;
  body.innerHTML = procHtml(1);
  try {
    if (UP.store && isReady()) {
      const uid = (window.__sgmSession && window.__sgmSession.user && window.__sgmSession.user.uid) || null;
      // Materializa el doc de la unidad (docId = serie) antes de los
      // informes: un padre con solo subcolección es "fantasma" en
      // Firestore y NO aparece en la query de suscribirUnidades, así
      // que sin esto la unidad nunca se vería en el parque en vivo.
      await guardarUnidad({ serie: unidadId });
      // Informes ya existentes de la unidad → para detectar re-carga del MISMO
      // (por fecha exacta / año) y ofrecer reemplazar en vez de duplicar.
      const existentesUnidad = await listarInformes(unidadId).catch(() => []);
      const sinQuitar = []; // informes reemplazados que no se pudieron borrar
      const ordenados = UP.items.slice().sort((a, b) => (a.ano || 0) - (b.ano || 0));
      let i = 0;
      let identidadGuardada = false; // la placa se guarda una sola vez (primer informe que la traiga)
      for (const item of ordenados) {
        i += 1;
        body.innerHTML = procHtml(i);
        let pdfMeta = null;
        if (item.file) pdfMeta = await subirPDF(unidadId, item.file);
        // Extrae las 6 mediciones del texto del informe (capa de texto
        // del PDF u OCR del escaneo/imagen, ya dejado en item.textoPdf).
        // La traza _diagnostico ayuda a calibrar las expresiones contra
        // informes reales sin adivinar a ciegas.
        // Extracción de mediciones. Preferencia: IA (Claude lee el PDF
        // nativo, agnóstica al formato) → si falla/sin saldo, fallback al
        // lector local regex/OCR. El editor manual queda como última red.
        let mediciones = null;
        let estado = 'pendiente_extraccion';
        let anoIA = null;
        let bloquesIA = null;
        let diagIA = null;
        if (UP.usarIA && pdfMeta && pdfMeta.storagePath && esPdf(item.file)) {
          try {
            setItemEstado(item, 'Analizando con IA…');
            const r = await extraerConIA({
              unidadId, serie: UP.serie,
              storagePath: pdfMeta.storagePath, filename: pdfMeta.filename,
              modelId: UP.modelId
            });
            mediciones = r.mediciones || {};
            bloquesIA = Array.isArray(r.bloques) ? r.bloques : [];
            // Diagnóstico de extracción (ADR-007): resumen+usage del server +
            // la interpretación cruda (mediciones) para persistir e inspeccionar.
            diagIA = { ...(r.diagnostico || {}), mediciones_raw: mediciones };
            anoIA = mediciones.ano != null ? mediciones.ano : null;
            // La IA también leyó la placa de características: enriquece el
            // doc de la unidad (fabricante, potencia, tensiones, etc.) una
            // sola vez. guardarUnidad usa merge + deepClean → no pisa lo ya
            // guardado con vacíos. Falla suave: no aborta el informe.
            if (mediciones.unidad && !identidadGuardada) {
              try {
                await guardarUnidad({ serie: unidadId, ...mediciones.unidad });
                identidadGuardada = true;
              } catch (e) {
                console.warn('[pruebas-electricas] no se pudo guardar la identidad de la unidad', e);
              }
            }
            estado = 'extraido_ia';
            console.info(`[pruebas-electricas] IA ${r.modelUsed} ${esc(UP.serie)} · ${anoIA || item.ano || 's/a'} · tokens`, r.usage);
          } catch (err) {
            console.warn('[pruebas-electricas] IA falló, fallback al lector local', err);
            toast('IA no disponible: se usó el lector local.', 'warn');
          }
        }
        if (!mediciones) {
          // Extrae las 6 mediciones del texto del informe (capa de texto
          // del PDF u OCR del escaneo/imagen, ya dejado en item.textoPdf).
          const med = extraerMediciones(item.textoPdf || '');
          const { _diagnostico } = med;
          mediciones = medicionesDelLector(med);
          estado = _diagnostico.campos.length ? 'extraido' : 'pendiente_extraccion';
          console.info(`[pruebas-electricas] extracción ${esc(UP.serie)} · ${item.ano || 's/a'} →`,
            _diagnostico.campos.length ? _diagnostico.campos.join(', ') : 'sin datos',
            _diagnostico.traza);
        }
        const informe = sanitizarInforme({
          ...mediciones,
          unidadId, serie: UP.serie,
          ano: anoIA != null ? anoIA : item.ano,
          // FP de bujes canónico (la IA solo lo trae en el bloque): se deriva el
          // peor tan δ y la peor ΔC1 vs placa → discrimina bujes del transformador.
          bushing: derivarBushing(conAno(bloquesIA, anoIA != null ? anoIA : item.ano)),
          // Placa CONGELADA del informe (config móvil: cada despliegue su placa).
          identidad: mediciones.unidad,
          pdf: pdfMeta ? { ...pdfMeta, estado } : undefined
        });
        // Upsert por fecha/año: si ya existe el MISMO informe, preguntar si
        // REEMPLAZAR (borra el anterior + su PDF) o crear uno nuevo. Evita
        // duplicados al re-cargar; el director tiene el control.
        const prev = buscarInformeExistente(existentesUnidad, informe.fecha, informe.ano);
        let reemplazado = null;
        if (prev) {
          // Previsualización lado a lado (guardado vs nuevo) para constatar si es
          // el MISMO informe o uno DISTINTO en la misma fecha (ADR-021).
          const decision = await confirmarUpsert(prev, informe, UP.serie, item);
          if (decision === 'reemplazar') reemplazado = prev;
        }
        // Primero se guarda el nuevo. El anterior y su PDF solo se borran cuando el nuevo
        // ya quedó: si no pasa la validación o falla la red, el que había sigue ahí.
        const nuevoId = await crearInforme(unidadId, informe, uid);
        if (reemplazado) {
          // El PDF viejo solo se borra si no es el recién subido ni lo usa otro informe.
          const rutaPrev = reemplazado.pdf && reemplazado.pdf.storagePath;
          const enUso = rutaPrev === (pdfMeta && pdfMeta.storagePath) || existentesUnidad.some((e) => e.id !== reemplazado.id && e.pdf && e.pdf.storagePath === rutaPrev);
          try {
            await eliminarInforme(unidadId, reemplazado.id);
            const idx = existentesUnidad.findIndex((e) => e.id === reemplazado.id);
            if (idx >= 0) existentesUnidad.splice(idx, 1);
            if (rutaPrev && !enUso) await eliminarPDF(rutaPrev).catch(() => {});
          } catch (e) {
            console.warn('[pruebas-electricas] no se pudo borrar el informe reemplazado', e);
            sinQuitar.push(informe.fecha || informe.ano);
          }
        }
        // Registra el nuevo en la lista local para detectar duplicados de los
        // SIGUIENTES items del mismo lote.
        existentesUnidad.push({ id: nuevoId, fecha: informe.fecha, ano: informe.ano, pdf: informe.pdf });
        // Diagnóstico de extracción (ADR-007) → Firestore subcol perezosa.
        // Se persiste SIEMPRE que la IA corrió (aunque bloques esté vacío): el
        // diagnóstico vacío también es señal. Falla suave: el informe queda
        // almacenado aunque el diagnóstico no se persista.
        if (diagIA) {
          try {
            await guardarBloques(unidadId, nuevoId, bloquesIA || [], diagIA);
            // El tablero abierto pudo leer el informe antes que sus bloques: que los vuelva a leer.
            state.bloquesCache.delete(nuevoId);
            const activa = state.unidadActiva && (state.unidadActiva.id || state.unidadActiva.serie);
            if (activa === unidadId) renderInformesUI(state.informes);
          } catch (e) {
            console.warn('[pruebas-electricas] no se pudo guardar el diagnóstico de extracción', e);
          }
        }
      }
      body.innerHTML = `<div class="proc"><div class="okc">✓</div>` +
        `<div class="bigp">${total === 1 ? 'Informe almacenado' : `${total} informes almacenados`}</div>` +
        `<p class="muted small">La matriz y las tablas se actualizarán en vivo.</p></div>`;
      setTimeout(closeUpload, 1400);
      if (sinQuitar.length) toast(`El informe nuevo quedó guardado, pero el anterior (${sinQuitar.join(', ')}) no se pudo quitar: bórralo desde la lista.`, 'warn');
      else toast(total === 1 ? 'Informe almacenado.' : `${total} informes almacenados.`);
    } else {
      body.innerHTML = `<div class="proc"><div class="okc">✓</div>` +
        `<div class="bigp">Modo demostración</div>` +
        `<p class="muted small">Firebase no está activo: los informes no se persistieron. ` +
        `Conecta el backend para almacenar.</p></div>`;
      setTimeout(closeUpload, 1800);
      toast('Sin backend: informes no persistidos.', 'warn');
    }
  } catch (err) {
    console.error('[pruebas-electricas] storeReport', err);
    body.innerHTML = `<div class="proc"><div class="bigp">No se pudo almacenar</div>` +
      `<p class="muted small">${esc(err.message || err)}</p>` +
      `<div class="mfoot"><button class="btn btn-ghost" id="mClose">Cerrar</button></div></div>`;
    const c = $('mClose'); if (c) c.onclick = closeUpload;
    toast('Error al almacenar los informes.', 'warn');
  }
}

/* ══════════════════════════════════════════════════════════════
   Editor de datos · captura manual de un informe
   ──────────────────────────────────────────────────────────────
   Los informes subidos son escaneos: el OCR del navegador no extrae
   sus valores de forma fiable, así que el tablero queda vacío. En vez
   de inventar números, este editor permite transcribir a mano lo que
   el ingeniero lee en el PDF. Reusa el overlay #ov/#mBody/#mTitle (no
   el flujo de carga). Al guardar persiste con actualizarInforme y el
   onSnapshot refresca matriz, tablas y gráficas en vivo.
   ══════════════════════════════════════════════════════════════ */

const CONFIGS_TAND = ['CH', 'CHL', 'CL', 'CLT', 'CT', 'CHT'];
const DEVANADOS_RES = ['AT', 'MT', 'BT'];
const ED = { unidadId: '', informeId: '', inf: null, model: null };

// número editable → string para el input (null/undefined → '')
function nstr(v) { return v == null ? '' : String(v); }
// string del input → número o null (admite coma decimal)
function nparse(v) {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// La fila que enseña el formulario cuando hay varias del mismo dato (dos tomas del mismo
// devanado, dos tensiones de la misma sección): la PEOR. Corregirla cambia solo esa.
const peorFila = (filas, valor) => filas.reduce((p, x) => (p && (valor(p) ?? -Infinity) >= (valor(x) ?? -Infinity) ? p : x), null);
const filaTand = (inf, c) => peorFila((inf.tand || []).filter((t) => t && t.code === c), (t) => t.valor_pct);
const filaRes = (inf, dev) => peorFila((inf.resistencia || []).filter((x) => x && devanadoDe(x.devanado) === dev), (x) => (x.no_medido ? null : deltaResistencia(x)));
// Las guardadas que no caben en las casillas fijas («MT y BT», «CH+CHL») también se
// enseñan: si no, seguirían contando sin que nadie pudiera corregirlas ni quitarlas.
const resSueltas = (inf) => (inf.resistencia || []).filter((x) => x && !DEVANADOS_RES.includes(devanadoDe(x.devanado)));
const seccionesTand = (inf) => [...new Set([...CONFIGS_TAND, ...(inf.tand || []).filter((t) => t && t.code).map((t) => t.code)])];

// Construye el modelo editable desde un informe existente.
function modeloDesdeInforme(inf) {
  const tand = {};
  seccionesTand(inf).forEach((c) => { tand[c] = nstr((filaTand(inf, c) || {}).valor_pct); });
  // 5: «verificar» de cualquiera de sus tomas; 3: el número que cuenta, aunque salga de sus fases.
  const casillaRes = (devanado, r, suyas = [r]) => {
    const v = r.no_medido ? r.delta_max_pct : deltaResistencia(r);
    return { devanado, delta_max_pct: v == null ? '' : nstr(+v.toFixed(3)), verificar: suyas.some((x) => x && x.verificar), no_medido: !!r.no_medido };
  };
  const res = [...DEVANADOS_RES.map((dev) => casillaRes(dev, filaRes(inf, dev) || {}, (inf.resistencia || []).filter((x) => x && devanadoDe(x.devanado) === dev))),
    ...resSueltas(inf).map((r) => casillaRes(r.devanado || 'sin devanado', r))];
  const rel = (inf.relacion || []).map((r, i) => ({
    i, // de qué fila guardada salió
    devanado: r.devanado || 'AT',
    asociado: r.asociado || '',
    desviacion_pct: nstr(r.desviacion_pct)
  }));
  if (!rel.length) rel.push({ devanado: 'AT', asociado: 'MT', desviacion_pct: '' });
  const ais = (inf.aislamiento || []).map((a, i) => ({
    i,
    devanado: a.devanado || '',
    asociado: a.asociado || '',
    gohm: nstr(a.gohm)
  }));
  const drm = inf.drm || {};
  const drmOn = drm.tiempo_min_ms != null || drm.tiempo_max_ms != null;
  return {
    ano: nstr(inf.ano),
    fecha: inf.fecha || '',
    ejecutante: inf.ejecutante || '',
    equipo: inf.equipo || '',
    tand,
    excitacion_delta: nstr(inf.excitacion && inf.excitacion.delta_ext_pct),
    relacion: rel,
    resistencia: res,
    aislamiento: ais,
    collar_mw: nstr(inf.collar && inf.collar.max_mw),
    drmOn,
    drm_min: nstr(drm.tiempo_min_ms),
    drm_max: nstr(drm.tiempo_max_ms),
    confirmar: false
  };
}

function openEditor(unidadId, inf) {
  ED.unidadId = unidadId;
  ED.informeId = inf.id;
  ED.inf = inf;
  ED.model = modeloDesdeInforme(inf);
  const ov = $('ov');
  if (ov) {
    ov.classList.add('on');
    const sb = ov.querySelector('.stepbar');
    if (sb) sb.style.display = 'none'; // el editor no es multipaso
  }
  renderEditor();
}

// Vuelca lo escrito en el DOM al modelo antes de un re-render
// (añadir/quitar fila) para no perder lo ya tecleado.
function cosecharEditor() {
  const m = ED.model;
  if (!m) return;
  const g = (id) => { const e = $(id); return e ? e.value : ''; };
  m.ano = g('ed_ano');
  m.fecha = g('ed_fecha');
  m.ejecutante = g('ed_ejec');
  m.equipo = g('ed_equipo');
  Object.keys(m.tand).forEach((c) => { m.tand[c] = g('ed_tand_' + c); });
  m.excitacion_delta = g('ed_exc');
  m.collar_mw = g('ed_collar');
  m.resistencia.forEach((r, i) => {
    r.delta_max_pct = g('ed_res_d_' + i);
    const v = $('ed_res_v_' + i); if (v) r.verificar = v.checked;
    const n = $('ed_res_n_' + i); if (n) r.no_medido = n.checked;
  });
  m.relacion.forEach((r, i) => {
    r.devanado = g('ed_rel_dev_' + i);
    r.asociado = g('ed_rel_aso_' + i);
    r.desviacion_pct = g('ed_rel_d_' + i);
  });
  m.aislamiento.forEach((a, i) => {
    a.devanado = g('ed_ais_dev_' + i);
    a.asociado = g('ed_ais_aso_' + i);
    a.gohm = g('ed_ais_g_' + i);
  });
  const on = $('ed_drm_on'); if (on) m.drmOn = on.checked;
  m.drm_min = g('ed_drm_min');
  m.drm_max = g('ed_drm_max');
  const conf = $('ed_confirmar'); if (conf) m.confirmar = conf.checked;
  const rev = $('ed_revisado'); if (rev) m.revisado = rev.checked;
}

// El lector local (sin IA) saca un número por prueba y no sabe de qué devanado es: se
// enseña para que la persona lo escriba en su fila.
function leidoSinConfirmarHtml(inf) {
  const v = Object.keys(NOMBRE_PRUEBA).filter((k) => leidoSinConfirmar(inf, k) != null).map((k) => `${NOMBRE_PRUEBA[k]} ${+leidoSinConfirmar(inf, k).toFixed(3)}${UNIDAD_LEIDO[k]}`);
  return v.length ? `<p class="pe-aviso-mano">Leído sin IA y sin confirmar: ${esc(v.join(' · '))}. Compáralo con el PDF: si es una medida, déjala escrita en su fila; si no, déjala en blanco. Luego marca la casilla «Ya comparé con el PDF», al final.</p>` : '';
}
const NOMBRE_PRUEBA = { tand: 'tan δ', excitacion: 'excitación', collar: 'collar caliente', relacion: 'relación', resistencia: 'resistencia de devanados', aislamiento: 'aislamiento' };

// Al confirmar un informe viejo solo cuenta lo escrito en el formulario. Antes de marcar
// la casilla se dice qué lectura del PDF dejaría de contar, para que nadie descarte a
// ciegas una falla que el formulario no enseña.
function dejariaDeContarHtml(inf) {
  const d = state.bloquesCache.get(inf.id), m = modeloDesdeInforme(inf);
  if (!d || !d.bloques || !d.bloques.length) return '';
  const con = completarInforme({ ...inf, editados: pruebasEditadas(inf, m, m, { confirmar: true }) }, d.bloques, kvsUnidadActiva());
  const opts = opcionesNorma(kvsUnidadActiva());
  const num = (k, i) => { const v = metricaPrueba(k, i, { kvs: kvsUnidadActiva() }); return v == null ? null : `${+v.toFixed(3)}${UNIDAD_LEIDO[k] || ' MΩ'}`; };
  const v = Object.entries({ ...NOMBRE_PRUEBA, nucleo: 'aislamiento del núcleo' }).map(([k, n]) => {
    const a = num(k, inf), b = num(k, con), ra = calificarPrueba(k, inf, opts), mejora = ra.estado.nivel > 0 && ra.estado.nivel > calificarPrueba(k, con, opts).estado.nivel;
    return mejora || (a !== b && a != null) ? `${n} ${mejora ? ra.texto : a} (${b == null ? 'aquí está en blanco' : `aquí dice ${b}`})` : '';
  }).filter(Boolean);
  return v.length ? ` <b>Del PDF dejaría de contar:</b> ${esc(v.join(' · '))}.` : '';
}

function renderEditor() {
  const m = ED.model;
  const body = $('mBody');
  const title = $('mTitle');
  if (!body || !m) return;
  const leido = !isReady() || state.bloquesCache.has(ED.inf.id);
  if (title) title.textContent = `Editar datos · ${esc(ED.inf.ano || ED.inf.id)}`;

  const tandInputs = Object.keys(m.tand).map((c) =>
    `<label class="ed-cell"><span>${esc(c)}</span>` +
    `<input class="inp" id="ed_tand_${esc(c)}" type="text" inputmode="decimal" ` +
    `value="${esc(m.tand[c])}" placeholder="%"></label>`
  ).join('');

  const resRows = m.resistencia.map((r, i) =>
    `<div class="ed-row ed-row-res${String(r.devanado).length > 8 ? ' ed-row-larga' : ''}">` +
    `<span class="ed-dev">${esc(r.devanado)}</span>` +
    `<input class="inp" id="ed_res_d_${i}" type="text" inputmode="decimal" ` +
    `value="${esc(r.delta_max_pct)}" placeholder="desbalance %">` +
    `<label class="ed-flag"><input type="checkbox" id="ed_res_v_${i}" ${r.verificar ? 'checked' : ''}> verificar</label>` +
    `<label class="ed-flag"><input type="checkbox" id="ed_res_n_${i}" ${r.no_medido ? 'checked' : ''}> no medido</label>` +
    `</div>`
  ).join('');

  const relRows = m.relacion.map((r, i) =>
    `<div class="ed-row" style="grid-template-columns:1fr 1fr 1fr auto" data-rel="${i}">` +
    `<input class="inp" id="ed_rel_dev_${i}" type="text" value="${esc(r.devanado)}" placeholder="Devanado (AT)">` +
    `<input class="inp" id="ed_rel_aso_${i}" type="text" value="${esc(r.asociado)}" placeholder="Asociado (MT / Terc.)">` +
    `<input class="inp" id="ed_rel_d_${i}" type="text" inputmode="decimal" value="${esc(r.desviacion_pct)}" placeholder="desv. %">` +
    `<button type="button" class="fi-del" data-rel-del="${i}" title="Quitar">✕</button>` +
    `</div>`
  ).join('');

  const aisRows = m.aislamiento.length
    ? m.aislamiento.map((a, i) =>
        `<div class="ed-row" style="grid-template-columns:1fr 1fr 1fr auto" data-ais="${i}">` +
        `<input class="inp" id="ed_ais_dev_${i}" type="text" value="${esc(a.devanado)}" placeholder="Devanado (P)">` +
        `<input class="inp" id="ed_ais_aso_${i}" type="text" value="${esc(a.asociado)}" placeholder="Asociado (Tierra)">` +
        `<input class="inp" id="ed_ais_g_${i}" type="text" inputmode="decimal" value="${esc(a.gohm)}" placeholder="GΩ">` +
        `<button type="button" class="fi-del" data-ais-del="${i}" title="Quitar">✕</button>` +
        `</div>`
      ).join('')
    : `<p class="muted small" style="margin:0 0 8px">Sin medidas de aislamiento. Agrega una si el informe las trae.</p>`;

  body.innerHTML =
    `<p class="muted small" style="margin:0 0 14px">Transcribe los valores tal como aparecen en el PDF. ` +
    `Deja en blanco lo que el informe no mida (mejor vacío que inventado). La calificación se recalcula sola.</p>` +
    leidoSinConfirmarHtml(ED.inf) +

    `<div class="ed-grid2">` +
    `<label class="ed-cell"><span>Año</span><input class="inp" id="ed_ano" type="text" inputmode="numeric" value="${esc(m.ano)}" placeholder="2025"></label>` +
    `<label class="ed-cell"><span>Fecha</span><input class="inp" id="ed_fecha" type="text" value="${esc(m.fecha)}" placeholder="09/08/2025"></label>` +
    `</div>` +
    `<div class="ed-grid2">` +
    `<label class="ed-cell"><span>Ejecutante</span><input class="inp" id="ed_ejec" type="text" value="${esc(m.ejecutante)}" placeholder="Applus"></label>` +
    `<label class="ed-cell"><span>Equipo</span><input class="inp" id="ed_equipo" type="text" value="${esc(m.equipo)}" placeholder="DOBLE M4100"></label>` +
    `</div>` +

    `<div class="flbl" style="margin-top:14px">tan δ por sección (%)</div>` +
    `<div class="ed-tand">${tandInputs}</div>` +

    `<div class="ed-grid2" style="margin-top:14px">` +
    `<label class="ed-cell"><span>Excitación · Δ corr. máx (%)</span><input class="inp" id="ed_exc" type="text" inputmode="decimal" value="${esc(m.excitacion_delta)}" placeholder="4.41"></label>` +
    `<label class="ed-cell"><span>Collar caliente · máx (mW)</span><input class="inp" id="ed_collar" type="text" inputmode="decimal" value="${esc(m.collar_mw)}" placeholder="49"></label>` +
    `</div>` +

    `<div class="flbl" style="margin-top:14px">Relación de transformación · desviación (%)</div>` +
    `<div id="ed_rel">${relRows}</div>` +
    `<button type="button" class="btn btn-ghost btn-sm" id="ed_rel_add" style="margin-top:6px">+ Añadir relación</button>` +

    `<div class="flbl" style="margin-top:14px">Resistencia de devanados · desbalance (%)</div>` +
    `<div id="ed_res">${resRows}</div>` +

    `<div class="flbl" style="margin-top:14px">Resistencia de aislamiento (GΩ)</div>` +
    `<div id="ed_ais">${aisRows}</div>` +
    `<button type="button" class="btn btn-ghost btn-sm" id="ed_ais_add" style="margin-top:6px">+ Añadir aislamiento</button>` +

    `<label class="chk" style="margin-top:16px"><input type="checkbox" id="ed_drm_on" ${m.drmOn ? 'checked' : ''}>` +
    `<span>Este informe incluye prueba DRM del conmutador (OLTC).</span></label>` +
    `<div class="ed-grid2" id="ed_drm_box" style="${m.drmOn ? '' : 'display:none'}">` +
    `<label class="ed-cell"><span>Tiempo transición mín (ms)</span><input class="inp" id="ed_drm_min" type="text" inputmode="decimal" value="${esc(m.drm_min)}" placeholder="56"></label>` +
    `<label class="ed-cell"><span>Tiempo transición máx (ms)</span><input class="inp" id="ed_drm_max" type="text" inputmode="decimal" value="${esc(m.drm_max)}" placeholder="66"></label>` +
    `</div>` +

    // Informes corregidos antes de que se guardara qué prueba se tocó: sin esta casilla, un
    // valor bueno que no cambia no habría cómo darlo por bueno.
    (Object.keys(NOMBRE_PRUEBA).some((k) => leidoSinConfirmar(ED.inf, k) != null)
      ? `<label class="chk" style="margin-top:12px"><input type="checkbox" id="ed_revisado" ${m.revisado ? 'checked' : ''}>` +
        `<span><b>Ya comparé con el PDF lo que se leyó sin IA.</b> Los valores de este formulario son los correctos; lo que no está en su fila no es una medida.</span></label>`
      : '') +
    (corregidoSinMarca(ED.inf) && !leido
      ? `<p class="muted small" id="ed_cargando" style="margin-top:12px">${state.sinLeer.has(ED.inf.id) ? 'No se pudo leer lo que se sacó del PDF: revisa la conexión y vuelve a abrir la unidad para confirmar estos valores.' : 'Cargando lo que se leyó del PDF: en un momento podrás confirmar estos valores.'}</p>`
      : corregidoSinMarca(ED.inf)
      ? `<label class="chk" style="margin-top:12px"><input type="checkbox" id="ed_confirmar" ${m.confirmar ? 'checked' : ''}>` +
        `<span><b>Estos valores son los correctos.</b> Que cuenten en vez de lo que se leyó del PDF.${dejariaDeContarHtml(ED.inf)}</span></label>`
      : '') +

    `<div class="mfoot">` +
    `<button class="btn btn-ghost" id="ed_cancel">Cancelar</button>` +
    `<button class="btn btn-primary" id="ed_save">Guardar datos</button></div>`;

  $('ed_cancel').onclick = closeUpload;
  $('ed_save').onclick = saveEditor;
  $('ed_rel_add').onclick = () => {
    cosecharEditor();
    m.relacion.push({ devanado: 'AT', asociado: '', desviacion_pct: '' });
    renderEditor();
  };
  $('ed_ais_add').onclick = () => {
    cosecharEditor();
    m.aislamiento.push({ devanado: '', asociado: '', gohm: '' });
    renderEditor();
  };
  const drmOn = $('ed_drm_on');
  if (drmOn) drmOn.onchange = () => {
    const box = $('ed_drm_box');
    if (box) box.style.display = drmOn.checked ? '' : 'none';
  };
  body.querySelectorAll('[data-rel-del]').forEach((b) => {
    b.onclick = () => {
      cosecharEditor();
      m.relacion.splice(Number(b.dataset.relDel), 1);
      if (!m.relacion.length) m.relacion.push({ devanado: 'AT', asociado: 'MT', desviacion_pct: '' });
      renderEditor();
    };
  });
  body.querySelectorAll('[data-ais-del]').forEach((b) => {
    b.onclick = () => {
      cosecharEditor();
      m.aislamiento.splice(Number(b.dataset.aisDel), 1);
      renderEditor();
    };
  });
}

// Una casilla con «0,45 GΩ» no es una casilla vacía: guardarla así borraba la medida y la
// prueba quedaba «dentro de norma». Tampoco se adivina la unidad (450 MΩ no son 450 GΩ).
function loQueNoSeEntiende(m) {
  const par = (r) => [r.devanado, r.asociado].filter(Boolean).join('–');
  const casillas = [['el año', m.ano], ...Object.entries(m.tand).map(([c, v]) => [`tan δ ${c}`, v]),
    ['la excitación', m.excitacion_delta], ['el collar caliente', m.collar_mw],
    ...m.relacion.map((r) => [`la relación ${par(r)}`, r.desviacion_pct]),
    ...m.resistencia.map((r) => [`la resistencia ${r.devanado}`, r.delta_max_pct]),
    ...m.aislamiento.map((a) => [`el aislamiento ${par(a)}`, a.gohm]),
    ...(m.drmOn ? [['el tiempo mínimo', m.drm_min], ['el tiempo máximo', m.drm_max]] : [])];
  const mala = casillas.find(([, v]) => String(v == null ? '' : v).trim() && nparse(v) == null);
  if (mala) return `No se entiende «${mala[1]}» en ${mala[0]}: escribe solo el número, sin la unidad.`;
  // Un valor recién escrito junto a la marca «no medido» se descartaba, y el aviso decía «guardados».
  const antes = modeloDesdeInforme(ED.inf).resistencia;
  const doble = m.resistencia.find((r, i) => r.no_medido && nparse(r.delta_max_pct) != null && r.delta_max_pct !== (antes[i] || {}).delta_max_pct);
  if (doble) return `La resistencia ${doble.devanado} tiene ${doble.delta_max_pct}% y también la marca «no medido»: quita la marca o borra el valor.`;
  const sinDevanado = m.aislamiento.find((a) => nparse(a.gohm) != null && !String(a.devanado || '').trim());
  return sinDevanado ? `Falta decir de qué devanado es el aislamiento de ${sinDevanado.gohm} GΩ.` : null;
}

// Arma el parche normativo desde el modelo editado, lo valida y lo persiste.
//
// El formulario enseña un resumen de lo guardado. Lo que NO se tocó se vuelve a guardar tal
// como estaba, con sus lecturas por fase, su toma y sus bujes: antes se perdían, y un
// informe fuera de norma podía quedar «dentro» con solo corregir el ejecutante (99 §285).
// La fila que sí se corrigió guarda solo lo escrito: las fases que leyó la IA dirían otra cosa.
async function saveEditor() {
  cosecharEditor();
  const m = ED.model;
  const pega = loQueNoSeEntiende(m);
  if (pega) return toast(pega, 'warn');
  const inf = ED.inf;
  const antes = modeloDesdeInforme(inf);
  const igual = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  // Cada fila del formulario con la guardada de la que salió, si nadie la cambió.
  const filas = (guardadas, previas, ahora, valor, nueva) => ahora.map((r) => {
    const g = r.i == null ? null : (guardadas || [])[r.i], p = previas[r.i];
    if (!g) return nueva(r);
    if (igual(p, r)) return g;
    // Cambiar el rótulo no cambia la medida: sus fases y su toma se quedan.
    return r[valor] === p[valor] ? { ...g, devanado: r.devanado, asociado: r.asociado, calif: '' } : nueva(r);
  }).filter(Boolean);
  const tandGuardada = inf.tand || [];
  const tand = [
    ...Object.keys(m.tand).flatMap((c) => {
      const suyas = tandGuardada.filter((t) => t && t.code === c);
      return m.tand[c] === antes.tand[c] ? suyas : [{ code: c, valor_pct: nparse(m.tand[c]) }, ...suyas.filter((t) => t !== filaTand(inf, c))];
    }),
    ...tandGuardada.filter((t) => t && !t.code) // sin sección no hay casilla donde enseñarla
  ];
  const relacion = filas(inf.relacion, antes.relacion, m.relacion, 'desviacion_pct', (r) => (
    // La fila AT/MT en blanco que ofrece el formulario no es una medición.
    nparse(r.desviacion_pct) == null && ((r.asociado || '').trim() === '' || antes.relacion.some((p) => igual(p, r))) ? null : {
      devanado: (r.devanado || 'AT').trim() || 'AT',
      asociado: (r.asociado || '').trim(),
      desviacion_pct: nparse(r.desviacion_pct)
    }));
  const sueltas = resSueltas(inf);
  const resistencia = m.resistencia.flatMap((r, i) => {
      const p = antes.resistencia[i], suelta = sueltas[i - DEVANADOS_RES.length];
      const suyas = suelta ? [suelta] : (inf.resistencia || []).filter((x) => x && devanadoDe(x.devanado) === r.devanado);
      const vista = suelta || filaRes(inf, r.devanado);
      const otras = r.no_medido ? [] : suyas.filter((x) => x !== vista).map((x) => (p.verificar && !r.verificar ? { ...x, verificar: false, calif: '', fases: (x.fases || []).map((f) => ({ ...f, verificar: false })) } : x));
      if (igual(r, p)) return suyas;
      // Marcar «verificar» no cambia la medida: se conserva con su marca nueva.
      if (suyas.length && r.delta_max_pct === p.delta_max_pct && r.no_medido === p.no_medido) {
        return suyas.map((x) => ({ ...x, verificar: r.verificar, calif: '', fases: (x.fases || []).map((f) => ({ ...f, verificar: r.verificar && f.verificar })) }));
      }
      if (nparse(r.delta_max_pct) == null && !r.verificar && !r.no_medido) return otras;
      return [{
        devanado: vista ? vista.devanado : r.devanado,
        ...(r.no_medido ? { no_medido: true } : { delta_max_pct: nparse(r.delta_max_pct) }),
        ...(r.verificar ? { verificar: true } : {})
      }, ...otras];
  });
  const aislamiento = filas(inf.aislamiento, antes.aislamiento, m.aislamiento, 'gohm', (a) => (
    (a.devanado || '').trim() === '' || nparse(a.gohm) == null ? null : {
      devanado: (a.devanado || '').trim(),
      asociado: (a.asociado || '').trim(),
      gohm: nparse(a.gohm)
    }));
  const excDelta = nparse(m.excitacion_delta);
  const collarMw = nparse(m.collar_mw);
  const editados = pruebasEditadas(inf, antes, m, { confirmar: m.confirmar });
  // Lo leído sin IA deja de estar «sin confirmar» cuando la persona marca la casilla o
  // escribe ESE número en una fila. Medir la baja no dice nada de lo que se leyó de la alta.
  const escrito = { relacion: m.relacion.map((r) => r.desviacion_pct), resistencia: m.resistencia.map((r) => r.delta_max_pct), aislamiento: m.aislamiento.map((a) => a.gohm) };
  const sinConfirmar = m.revisado ? {} : Object.fromEntries(Object.entries(inf.sin_confirmar || {})
    .filter(([k, v]) => !(k === 'collar' ? pruebaCorregida({ editados }, k) : (escrito[k] || []).some((x) => { const n = nparse(x); return n != null && (k === 'relacion' ? Math.abs(n) === Math.abs(v) : n === v); }))));
  const entrada = {
    unidadId: ED.unidadId,
    serie: inf.serie || ED.unidadId,
    serie_en_pdf: inf.serie_en_pdf || '',
    tipo: inf.tipo,
    tipo_prueba: inf.tipo_prueba,
    ano: nparse(m.ano),
    fecha: (m.fecha || '').trim(),
    ejecutante: (m.ejecutante || '').trim(),
    equipo: (m.equipo || '').trim(),
    tand,
    excitacion: m.excitacion_delta === antes.excitacion_delta ? inf.excitacion
      : excDelta == null ? {} : { devanado: 'AT', delta_ext_pct: excDelta },
    relacion,
    resistencia,
    aislamiento,
    collar: m.collar_mw === antes.collar_mw ? inf.collar : collarMw == null ? {} : { max_mw: collarMw },
    identidad: inf.identidad, // da el mínimo de aislamiento de cada devanado
    // Lo que se corrigió aquí manda sobre lo que leyó la IA (la tarjeta lo dice).
    editados,
    ...(inf.sin_confirmar ? { sin_confirmar: sinConfirmar } : {}),
    pdf: inf.pdf ? { ...inf.pdf, estado: 'procesado' } : undefined
  };
  // Mientras quede algo leído sin IA y sin confirmar, el informe sigue diciéndolo.
  if (inf.pdf && inf.pdf.estado === 'extraido' && !m.revisado
    && ['tand', 'excitacion'].some((k) => leidoSinConfirmar({ ...entrada, pdf: inf.pdf }, k) != null)) entrada.pdf.estado = 'extraido';
  if (igual([m.drmOn, m.drm_min, m.drm_max], [antes.drmOn, antes.drm_min, antes.drm_max])) entrada.drm = inf.drm;
  else if (m.drmOn) {
    const lo = nparse(m.drm_min);
    const hi = nparse(m.drm_max);
    entrada.drm = {
      conmutador: (inf.drm && inf.drm.conmutador) || {},
      tiempo_min_ms: lo,
      tiempo_max_ms: hi,
      transiciones: (inf.drm && inf.drm.transiciones) || []
    };
  }

  const limpio = sanitizarInforme(entrada);
  const errs = validarInforme(limpio);
  if (errs.length) return toast(errs[0], 'warn');

  const btn = $('ed_save');
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
  try {
    await actualizarInforme(ED.unidadId, ED.informeId, limpio);
    toast(`Datos del informe ${limpio.ano || ''} guardados.`);
    closeUpload(); // onSnapshot refresca matriz, tablas y gráficas
  } catch (err) {
    console.error('[pruebas-electricas] saveEditor', err);
    if (btn) { btn.disabled = false; btn.textContent = 'Guardar datos'; }
    const detalle = (err && (err.code || err.message)) ? ` (${err.code || err.message})` : '';
    toast(`No se pudieron guardar los datos${detalle}.`, 'warn');
  }
}

// El HTML usa onclick="openUpload()"/"closeUpload()" → exponer en window
window.openUpload = openUpload;
window.closeUpload = closeUpload;

// pdf.js: se precarga al arrancar para que el primer PDF no espere a la
// descarga. El worker y la versión los fija el cargador (SSoT), no aquí.
cargarPdfJs().catch(() => { /* se reintenta al abrir el primer PDF */ });

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', arrancar);
} else {
  arrancar();
}
