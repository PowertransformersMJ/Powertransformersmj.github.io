// ══════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — «Ver dónde se instaló cada accesorio (todos)», en el tablero del contrato (99 §239)
// ──────────────────────────────────────────────────────────────
// Pedido del Ingeniero (2026-11-28): «necesito detalle de todos los accesorios cada
// uno de ellos» → «Sí, agrégalo» (un botón «Ver todos»).
//
// Un botón sobre la tabla «Stock por ítem» abre y cierra una vista con el detalle de
// §238 de TODOS los accesorios que muestra la tabla (respeta su búsqueda y su filtro, y
// lo dice): arriba un resumen general y lo instalado por accesorio, cada uno en su unidad;
// luego cada accesorio con instalaciones (título, resumen y su tabla por transformador,
// la MISMA del detalle individual); al final, en tablas cortas, los que no tienen
// instalaciones (con su disponible) y los que tienen 0 en el contrato.
// Se repinta en vivo sin cerrarse (el módulo de §238 la llama cada vez que el tablero
// pinta la tabla). «Imprimir esta vista» imprime solo la vista: dentro de la pestaña del
// contrato el tablero es un marco y Ctrl/Cmd+P imprime la página de afuera, recortada.
//
// La carga ui/suministros-instalaciones.js, perezosa (`32 L-102`). Sus piezas se piden
// por espacio de nombres y se comprueba que existan: con un vecino viejo en caché no se
// muestra el botón y nada se rompe (`32 L-102 (5)`). Los datos: domain/suministros_instalaciones_todos.js.
// ══════════════════════════════════════════════════════════════

import * as INST from './suministros-instalaciones.js';
import { instalacionesDeTodos } from '../domain/suministros_instalaciones_todos.js';

const ID_BARRA = 'instTodosBarra';
const ID_BOTON = 'instTodosBoton';
const ID_VISTA = 'instTodos';
const ID_TITULO = 'instTodosTitulo';
const ID_ANUNCIO = 'instTodosAnuncio';
const ID_AYUDA = 'instTodosAyuda';
const AYUDA_IMPRIMIR = 'Para imprimir, use el botón «Imprimir esta vista»: con Ctrl+P (Cmd+P en Mac) el tablero sale cortado.';
const ESPERA_ANUNCIO = 600;            // ms: el anuncio espera a que se deje de escribir en la búsqueda
const HOJA_ESTILO = 'suministros-instalaciones-todos.css';
const CLASE_IMPRIMIENDO = 'inst-todos-imprimiendo';
const CLASE_FUERA = 'inst-todos-fuera';
const PIEZAS = ['htmlResumenInstalado', 'htmlAvisosItem', 'htmlTablaTransformadores', 'htmlIngresos', 'estadoOrdenes', 'fmtCant'];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const plural = (n, uno, varios) => (n === 1 ? uno : varios);
const negrita = (s) => `<b>${s}</b>`;
const plano = (s) => String(s);

/** ¿El módulo de §238 cargado trae las piezas que esta vista usa? (con uno viejo en caché, no) */
export function piezasListas(mod = INST) {
  return PIEZAS.every((p) => typeof mod[p] === 'function');
}

/** Id del encabezado de un accesorio (el código, solo con letras, números, guion y guion bajo). */
export const idItem = (codigo) => 'instTodos-' + String(codigo).replace(/[^\w-]/g, '_');

/** «en 4 transformadores distintos de 3 subestaciones (1 sin subestación indicada)» ('' si ninguno). */
function dondeTodos(r, num) {
  if (!r.transformadores) return '';
  let t = `en ${num(r.transformadores)} ${plural(r.transformadores, 'transformador', 'transformadores distintos')}`;
  if (r.subestaciones) t += ` de ${num(r.subestaciones)} ${plural(r.subestaciones, 'subestación', 'subestaciones')}`;
  const sinSE = r.transformadoresSinSubestacion || 0;
  if (sinSE) t += sinSE === r.transformadores ? ' (sin subestación indicada)' : ` (${sinSE} sin subestación indicada)`;
  return t;
}

/**
 * La frase principal del resumen general (plana para el anuncio; con `num` para el HTML).
 * @param {object} res  resultado de `instalacionesDeTodos`
 */
export function textoResumenTodos(res, num = plano) {
  if (!res.mostrados) {
    return res.accesorios ? 'Ningún accesorio coincide con la búsqueda o el filtro de la tabla.' : 'Todavía no hay accesorios para mostrar en este contrato.';
  }
  const r = res.resumen;
  const n = r.conInstalaciones;
  const uno = res.mostrados === 1;
  const cuantos = res.filtrado
    ? (uno ? 'El accesorio que deja ver el filtro de la tabla' : `los ${num(res.mostrados)} accesorios que deja ver el filtro de la tabla`)
    : (uno ? 'El único accesorio del contrato' : `los ${num(res.accesorios)} accesorios del contrato`);
  const resto = [];
  if (res.sin.length) resto.push(`${num(res.sin.length)} ${plural(res.sin.length, 'no tiene', 'no tienen')} instalaciones todavía`);
  if (res.sinCantidad.length) resto.push(`${num(res.sinCantidad.length)} ${plural(res.sinCantidad.length, 'no tiene', 'no tienen')} cantidad en el contrato`);
  if (!n) {
    if (uno) return `${cuantos} ${res.sinCantidad.length ? 'no tiene cantidad en el contrato' : 'no tiene instalaciones todavía'}.`;
    return `Ninguno de ${cuantos} tiene instalaciones todavía` + (res.sinCantidad.length ? ` (${resto[resto.length - 1]})` : '') + '.';
  }
  const donde = dondeTodos(r, num);
  let t = `${uno ? cuantos : `${num(n)} de ${cuantos}`} ${plural(n, 'tiene', 'tienen')} instalaciones${donde ? `, ${donde}` : ''}.`;
  if (resto.length) t += ` Además, ${resto.join(' y ')}.`;
  return t;
}

/** Lo instalado de cada unidad de medida, por separado: «11 Und» o «13 Und · 0,75 Kg». */
function htmlPorUnidad(res, estado) {
  const pu = res.resumen.porUnidad;
  if (!pu.length) return '';
  const lista = (campo) => pu.filter((x) => x[campo] > 0).map((x) => negrita(`${INST.fmtCant(x[campo])} ${esc(x.unidad)}`)).join(' · ');
  let h = pu.length === 1
    ? `En total: ${lista('total')}.`
    : `En total, cada unidad de medida por separado (no se suman unidades distintas): ${lista('total')}.`;
  if (estado === 'ok') {
    h += pu.some((x) => x.porRegistrar > 0)
      ? ` De eso, por registrar según las órdenes de entrada: ${lista('porRegistrar')}.`
      : ' Todo está registrado en Movimientos.';
  }
  return `<p class="inst-todos-linea">${h}</p>`;
}

/**
 * Dónde quedó, en corto, para el índice: «2 transformadores», «1 transformador + 3 Und sin transformador»
 * o «sin transformador indicado». Lo que no quedó en un transformador se dice aparte (no parece que fue a ellos).
 */
function dondeCorto(det) {
  const sinTr = det.sinTransformador || 0;
  const sinUbicar = det.sinDesglose || 0;
  if (!det.transformadores) {
    if (sinUbicar > 0 && !(sinTr > 0)) return 'por registrar sin ubicar';
    return det.total > 0 ? 'sin transformador indicado' : 'no cuadra con −Egresos';
  }
  let t = `${det.transformadores} ${plural(det.transformadores, 'transformador', 'transformadores')}`;
  if (sinTr > 0) t += ` + ${INST.fmtCant(sinTr)} ${det.unidad} sin transformador`;
  if (sinUbicar > 0) t += ` + ${INST.fmtCant(sinUbicar)} ${det.unidad} por registrar sin ubicar`;
  return t;
}

const notaEstado = {
  leyendo: 'Leyendo las órdenes de entrada y salida: por ahora se cuentan solo los movimientos.',
  error: 'No se pudieron leer las órdenes de entrada y salida: se cuentan solo los movimientos, como en la tabla.',
  sin_nexo: 'Este contrato no se cruza con las órdenes de entrada y salida: todo sale de los movimientos registrados.'
};

function htmlResumenGeneral(res, estado, opciones) {
  const r = res.resumen;
  const partes = [];
  if (res.filtrado) {
    partes.push(`<p class="inst-todos-filtro">La tabla tiene una búsqueda o un filtro${opciones.filtro ? ` (${esc(opciones.filtro)})` : ''}: ` +
      `aquí están solo los <b>${res.mostrados}</b> de <b>${res.accesorios}</b> accesorios que deja ver. Para verlos todos, quítelo en la tabla.</p>`);
  }
  if (notaEstado[estado]) partes.push(`<p class="inst-nota">${notaEstado[estado]}</p>`);
  partes.push(`<p class="inst-todos-linea">${textoResumenTodos(res, negrita)}</p>`);
  if (res.con.length) {
    const ir = (id, foco, h) => `<a href="#${id}" data-inst-todos-ir="${id}" data-inst-foco="${esc(foco)}">${h}</a>`;
    partes.push(`<p class="inst-todos-linea">Instalado por accesorio, del que más al que menos (cada uno en su unidad):</p>
      <ol class="inst-todos-indice">${res.con.map((g) => `
        <li>${ir(idItem(g.codigo), 'ir-' + g.codigo, `<code>${esc(g.codigo)}</code> ${esc(g.nombre)}`)}: ` +
          `<b>${INST.fmtCant(g.det.total)}&nbsp;${esc(g.unidad)}</b> · ${esc(dondeCorto(g.det))}</li>`).join('')}
      </ol>`);
    partes.push(htmlPorUnidad(res, estado));
    const enAcc = (n) => `En <b>${n}</b> ${plural(n, 'accesorio hay unidades', 'accesorios hay unidades')}`;
    if (r.conSinTransformador) {
      partes.push(`<p class="inst-todos-linea">${enAcc(r.conSinTransformador)} que no dicen en qué transformador: se ven al final de su tabla.</p>`);
    }
    if (r.conSinDesglose) {
      partes.push(`<p class="inst-todos-linea">${enAcc(r.conSinDesglose)} por registrar que esta versión de la página no ubica: ` +
        'lo dice la nota del accesorio (recargue la página para verlas en su transformador).</p>');
    }
    if (r.descuadrados.length) {
      partes.push(`<p class="inst-alerta">⚠ No cuadra con la columna −Egresos de la tabla: ${r.descuadrados.map(esc).join(', ')}. ` +
        'Recargue la página; si sigue igual, avise para revisarlo.</p>');
    } else if (r.comparados) {
      partes.push('<p class="inst-todos-linea inst-sub">El total de cada accesorio es igual a su columna −Egresos de la tabla.</p>');
    }
  }
  const saltos = [];
  if (res.sin.length) saltos.push(`<a href="#instTodosSin" data-inst-todos-ir="instTodosSin" data-inst-foco="ir-sin">Sin instalaciones todavía (${res.sin.length})</a>`);
  if (res.sinCantidad.length) saltos.push(`<a href="#instTodosCero" data-inst-todos-ir="instTodosCero" data-inst-foco="ir-cero">Sin cantidad en el contrato (${res.sinCantidad.length})</a>`);
  if (saltos.length && res.con.length) partes.push(`<p class="inst-todos-linea inst-todos-saltos">Más abajo: ${saltos.join(' · ')}</p>`);
  return `<div class="inst-todos-resumen">${partes.join('')}</div>`;
}

/** Lo que queda de lo inicial, en el mismo párrafo del resumen del accesorio. */
function htmlDisponible(g) {
  const u = esc(g.unidad);
  const s = g.stock;
  let h = `<br>Disponible: <b>${INST.fmtCant(s.actual)} ${u}</b> de <b>${INST.fmtCant(s.inicial)} ${u}</b> ${plural(s.inicial, 'inicial', 'iniciales')}`;
  if (s.ingresado > 0) h += ` y <b>${INST.fmtCant(s.ingresado)} ${u}</b> de ingresos`;
  if (s.actual < 0) h += ' (se instaló más de lo que había)';
  return h + '.';
}

function htmlItem(g, estado) {
  const id = idItem(g.codigo);
  return `
    <section class="inst-todos-item">
      <h4 class="inst-todos-h4" id="${id}" tabindex="-1" data-inst-foco="${esc('item-' + g.codigo)}"><code>${esc(g.codigo)}</code> ${esc(g.nombre)}</h4>
      ${INST.htmlResumenInstalado(g.det, estado, g.det.total > 0 ? htmlDisponible(g) : '')}${INST.htmlAvisosItem(g.det)}${
  INST.htmlTablaTransformadores(g.det)}${INST.htmlIngresos(g.det)}
    </section>`;
}

/** Tabla corta de un grupo sin instalaciones (con caption, encabezados con scope y el código como encabezado de fila). */
function htmlGrupo({ id, foco, titulo, nota, caption, ultima, celda, lista }) {
  if (!lista.length) return '';
  return `
    <section class="inst-todos-grupo">
      <h4 class="inst-todos-h4" id="${id}" tabindex="-1" data-inst-foco="${foco}">${titulo} <span class="inst-sub">(${lista.length})</span></h4>
      <p class="inst-nota">${nota}</p>
      <div class="inst-todos-caja">
        <table class="inst-todos-corta">
          <caption class="inst-sr">${caption}</caption>
          <thead><tr><th scope="col">Código</th><th scope="col">Accesorio</th><th scope="col" class="inst-num">${ultima}</th></tr></thead>
          <tbody>${lista.map((g) => `
            <tr><th scope="row"><code>${esc(g.codigo)}</code></th><td>${esc(g.nombre)}</td><td class="inst-num">${celda(g)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;
}

/**
 * HTML de la vista de todos (texto escapado; sin DOM).
 * @param {object} res      de `instalacionesDeTodos`
 * @param {string} estado   de `estadoOrdenes`
 * @param {object} [opciones] { contratoId, filtro }  (filtro: texto de la búsqueda o el estado de la tabla, si hay)
 */
export function htmlTodos(res, estado, opciones = {}) {
  // Sin nada que mostrar no se ofrece imprimir (saldría una hoja casi en blanco).
  const imprimir = res.mostrados
    ? `<button type="button" class="btn btn-secondary inst-todos-accion" data-inst-todos-imprimir data-inst-foco="imprimir" aria-describedby="${ID_AYUDA}">Imprimir esta vista</button>`
    : '';
  const partes = [`
    <div class="inst-todos-cabeza">
      <h3 class="inst-todos-titulo" id="${ID_TITULO}" tabindex="-1" data-inst-foco="titulo">Dónde se instaló cada accesorio</h3>
      <div class="inst-todos-acciones">
        ${imprimir}
        <button type="button" class="btn btn-secondary inst-todos-accion" data-inst-todos-cerrar data-inst-foco="cerrar-arriba" aria-label="Cerrar la vista de todos">Cerrar</button>
      </div>
    </div>`];
  // El tablero vive en un marco de alto fijo dentro de la pestaña del contrato: Ctrl/Cmd+P lo imprime recortado.
  if (imprimir) partes.push(`<p class="inst-todos-ayuda" id="${ID_AYUDA}">${AYUDA_IMPRIMIR}</p>`);
  if (opciones.contratoId) {
    partes.push(`<p class="inst-todos-contrato">Contrato <b>${esc(opciones.contratoId)}</b><span class="inst-todos-impreso" data-inst-todos-impreso></span></p>`);
  }
  if (!res.mostrados) {
    // Con un filtro que no deja ver ninguno, se dice cuál es (como cuando sí deja ver alguno).
    const filtro = res.accesorios && opciones.filtro ? ` (${esc(opciones.filtro)})` : '';
    partes.push(`<p class="inst-resumen inst-vacio">${esc(textoResumenTodos(res)).replace(/\.$/, () => `${filtro}.`)}</p>`);
    return partes.join('');
  }
  partes.push(htmlResumenGeneral(res, estado, opciones));
  partes.push(res.con.map((g) => htmlItem(g, estado)).join(''));
  const u = (g) => esc(g.unidad);
  partes.push(htmlGrupo({
    id: 'instTodosSin', foco: 'grupo-sin', titulo: 'Sin instalaciones todavía', lista: res.sin, ultima: 'Disponible',
    nota: 'No se ha instalado ninguna unidad de estos accesorios en este contrato. Esto es lo que queda disponible.',
    caption: 'Accesorios sin instalaciones, con lo que queda disponible, por código.',
    celda: (g) => `<b>${INST.fmtCant(g.stock.actual)}</b>&nbsp;${u(g)}`
  }));
  partes.push(htmlGrupo({
    id: 'instTodosCero', foco: 'grupo-cero', titulo: 'Sin cantidad en el contrato', lista: res.sinCantidad, ultima: 'Unidad',
    nota: 'Su cantidad en el contrato es 0: no hay unidades para instalar.',
    caption: 'Accesorios con cantidad 0 en el contrato, por código.',
    celda: (g) => u(g)
  }));
  partes.push(`
    <div class="inst-todos-pie"><button type="button" class="btn btn-secondary inst-todos-accion" data-inst-todos-cerrar data-inst-foco="cerrar-abajo">Cerrar la vista de todos</button></div>`);
  return partes.join('');
}

/** Enlaza la hoja de estilo de la vista si la página (HTML viejo en caché) no la trae. */
function asegurarEstilo(doc) {
  if (doc.querySelector(`link[href*="${HOJA_ESTILO}"]`)) return;
  const l = doc.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL(`../../css/${HOJA_ESTILO}`, import.meta.url).href;
  doc.head.appendChild(l);
}

/** Texto del filtro de la tabla, si la página trae sus controles (búsqueda y estado); '' si no. */
function textoFiltro(doc) {
  const partes = [];
  const q = doc.getElementById('fBusqueda');
  if (q && String(q.value || '').trim()) partes.push(`búsqueda «${String(q.value).trim()}»`);
  const e = doc.getElementById('fEstado');
  if (e && e.value) {
    const op = e.options && e.selectedIndex >= 0 ? e.options[e.selectedIndex] : null;
    const t = String((op && op.textContent) || e.value).replace(/^[^\p{L}\p{N}]+/u, '').trim();
    partes.push(`estado ${t}`);
  }
  return partes.join(' · ');
}

/**
 * Pone el botón y la vista entre la pista y la tabla «Stock por ítem».
 * @param {object}   p
 * @param {HTMLElement} p.tbody   cuerpo de la tabla (cada fila de ítem trae `data-codigo`)
 * @param {Function} p.datos      () => { catalogo, movimientos, nexo, parque, parqueEstado, ordenes, contratoId }
 * @param {Document} [p.doc]
 * @returns {{ alPintarTabla:Function, abierta:Function, abrir:Function, cerrar:Function }|null}
 */
export function crearVistaTodos({ tbody, datos, doc = document } = {}) {
  if (!tbody || typeof datos !== 'function' || !piezasListas()) return null;
  if (doc.getElementById(ID_VISTA)) return null;                       // ya existe (no se duplica)
  const cajaTabla = tbody.closest('.table-wrap') || tbody.closest('table');
  if (!cajaTabla || !cajaTabla.parentNode) return null;
  asegurarEstilo(doc);
  const win = doc.defaultView || window;

  const barra = doc.createElement('div');
  barra.id = ID_BARRA;
  barra.className = 'inst-todos-barra';
  barra.innerHTML = `<button type="button" class="btn btn-secondary inst-todos-boton" id="${ID_BOTON}" aria-expanded="false" ` +
    `aria-controls="${ID_VISTA}">Ver dónde se instaló cada accesorio (todos)<span class="inst-todos-chev" aria-hidden="true"></span></button>` +
    `<p class="inst-sr" id="${ID_ANUNCIO}" aria-live="polite" aria-atomic="true"></p>`;
  const vista = doc.createElement('section');
  vista.id = ID_VISTA;
  vista.className = 'inst-todos';
  vista.hidden = true;
  vista.setAttribute('aria-labelledby', ID_TITULO);
  cajaTabla.parentNode.insertBefore(barra, cajaTabla);
  cajaTabla.parentNode.insertBefore(vista, cajaTabla);
  const boton = barra.querySelector('button');
  const anuncio = barra.querySelector('p');

  let ultimoHtml = '';
  let ultimoResumen = '';
  let resumenAnunciado = '';             // lo último que oyó el lector (o lo que había al abrir)
  let esperaAnuncio = 0;
  let firmaPintada = null;               // los códigos que dejaba ver la tabla en el último repintado

  const codigosVisibles = () => [...tbody.querySelectorAll('tr[data-codigo]')].map((tr) => tr.dataset.codigo);
  const elFoco = (clave) => [...vista.querySelectorAll('[data-inst-foco]')].find((x) => x.getAttribute('data-inst-foco') === clave) || null;

  // La vista se entera SOLA de que cambiaron las filas de la tabla, sin depender del aviso del tablero: un tablero
  // viejo en caché no avisa cuando la búsqueda o el filtro la dejan sin filas (`32 L-85`). Solo repinta si cambiaron
  // los códigos visibles (abrir un detalle de §238 también agrega una fila, y eso no cambia nada aquí).
  const Observador = win.MutationObserver;
  const observador = typeof Observador === 'function'
    ? new Observador(() => {
      try { if (!vista.hidden && codigosVisibles().join('\n') !== firmaPintada) pintar('datos'); } catch (err) { console.warn('[instalaciones] todos:', err); }
    })
    : null;

  /** El anuncio espera a que se deje de escribir en la búsqueda: una sola frase, no una por letra. */
  function anunciar() {
    win.clearTimeout(esperaAnuncio);
    esperaAnuncio = win.setTimeout(() => {
      if (vista.hidden || !ultimoResumen || ultimoResumen === resumenAnunciado) return;
      resumenAnunciado = ultimoResumen;
      anuncio.textContent = `Vista de todos actualizada. ${ultimoResumen}`;
    }, ESPERA_ANUNCIO);
  }

  function pintar(motivo) {
    if (vista.hidden) return;
    const d = datos() || {};
    const estado = INST.estadoOrdenes(d);
    const codigos = codigosVisibles();
    firmaPintada = codigos.join('\n');
    const res = instalacionesDeTodos({ catalogo: d.catalogo, codigos, movimientos: d.movimientos, nexo: d.nexo,
      parque: d.parque, parqueEstado: d.parqueEstado });
    const html = htmlTodos(res, estado, { contratoId: d.contratoId, filtro: textoFiltro(doc) });
    const resumen = textoResumenTodos(res);
    if (html !== ultimoHtml) {
      // Repintar borra el control que tenía el foco: se devuelve al mismo (o al título), sin mover la página.
      const activo = doc.activeElement;
      const clave = activo && vista.contains(activo) ? (activo.getAttribute('data-inst-foco') || 'titulo') : '';
      vista.innerHTML = html;
      ultimoHtml = html;
      if (clave) (elFoco(clave) || elFoco('titulo'))?.focus({ preventScroll: true });
    }
    const cambio = motivo !== 'abrir' && ultimoResumen && resumen !== ultimoResumen;
    ultimoResumen = resumen;
    if (motivo === 'abrir') resumenAnunciado = resumen;
    else if (cambio) anunciar();
  }

  function abrir() {
    vista.hidden = false;
    boton.setAttribute('aria-expanded', 'true');
    ultimoHtml = '';
    ultimoResumen = '';
    win.clearTimeout(esperaAnuncio);
    anuncio.textContent = '';
    pintar('abrir');
    if (observador) observador.observe(tbody, { childList: true });
    elFoco('titulo')?.focus();             // el lector dice el título; la vista queda a la vista
  }
  function cerrar(enfocarBoton) {
    if (observador) observador.disconnect();
    vista.hidden = true;
    boton.setAttribute('aria-expanded', 'false');
    vista.innerHTML = '';
    ultimoHtml = '';
    ultimoResumen = '';
    resumenAnunciado = '';
    firmaPintada = null;
    win.clearTimeout(esperaAnuncio);
    anuncio.textContent = '';
    marcarSoloVista(false);                // por si «afterprint» nunca llegó: un Ctrl+P después imprime todo
    if (enfocarBoton) boton.focus();
  }

  /** Imprime SOLO la vista: lo que no está en su camino hasta <body> se marca para no imprimirse. */
  function marcarSoloVista(si) {
    doc.documentElement.classList.toggle(CLASE_IMPRIMIENDO, si);
    doc.querySelectorAll('.' + CLASE_FUERA).forEach((x) => x.classList.remove(CLASE_FUERA));
    if (!si) return;
    for (let n = vista; n && n.parentElement && n !== doc.body; n = n.parentElement) {
      for (const h of n.parentElement.children) if (h !== n) h.classList.add(CLASE_FUERA);
    }
  }
  function imprimir() {
    sellar();
    marcarSoloVista(true);
    const limpiar = () => { win.removeEventListener('afterprint', limpiar); marcarSoloVista(false); };
    win.addEventListener('afterprint', limpiar);
    try { win.print(); } catch (err) { console.warn('[instalaciones] imprimir:', err); limpiar(); }
  }
  /** «· impreso el 28/11/2026, 10:32» (solo se ve en el papel). */
  function sellar() {
    const s = vista.querySelector('[data-inst-todos-impreso]');
    if (!s) return;
    const f = new Date().toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    s.textContent = ` · impreso el ${f}`;
  }
  win.addEventListener('beforeprint', sellar);

  boton.addEventListener('click', () => { if (vista.hidden) abrir(); else cerrar(false); });
  boton.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !vista.hidden) { e.preventDefault(); cerrar(false); } });
  vista.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t && t.closest)) return;
    if (t.closest('[data-inst-todos-cerrar]')) { cerrar(true); return; }
    if (t.closest('[data-inst-todos-imprimir]')) { imprimir(); return; }
    const a = t.closest('a[data-inst-todos-ir]');
    if (a) {
      // Salta al accesorio sin cambiar la dirección de la página (el tablero vive en un marco).
      e.preventDefault();
      const destino = doc.getElementById(a.getAttribute('data-inst-todos-ir'));
      if (destino) { destino.scrollIntoView({ block: 'start' }); destino.focus({ preventScroll: true }); }
    }
  });
  vista.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    cerrar(true);
  });

  return {
    /** El tablero acaba de pintar la tabla (datos en vivo, búsqueda o filtro): la vista abierta se repinta. */
    alPintarTabla() { pintar('datos'); },
    abierta: () => !vista.hidden,
    abrir,
    cerrar: () => cerrar(false)
  };
}
