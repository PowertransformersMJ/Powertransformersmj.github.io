// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · «Subir actas» y «Reemplazar por otra versión» de la pestaña «Actas por mes» (99 §245)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §245): las actas de cada aliado, por mes, «solas y a mano». Esta es la parte «a mano»: las
// actas hechas fuera de SGM y las de COMULSA (que no tiene generador). ui/facturacion/actas_por_mes.js la carga con
// import() al pulsar «Subir actas» o «Reemplazar por otra versión».
//   1. El aliado (obligatorio). Las de la UT CIDET-CDM se registran en su pestaña (99 §244), no aquí.
//   2. Los Word (.docx) y, si los hay, sus Excel «Resumen_…» (.xlsx): se emparejan por el nombre (sin «Resumen_» ni el
//      « (2)» del navegador); se saltan los «~$…», los .DS_Store y lo que no sea .docx ni .xlsx.
//   3. Con el Excel COMPLETO del generador, los equipos, el servicio, el mes y el contrato salen de él (el contrato de
//      otro aliado BLOQUEA; si el Word dice otro total, BLOQUEA). Sin Excel (COMULSA; el «ingeniero suministrado» de
//      APPLUS, que va como Brigada, respuesta 11.4) o con el de CDM, TYS o Moto con «+N» de antes de 99 §246 (traía
//      solo el primer equipo; el de ahora trae la columna «Matrícula» con todos y se lee del Excel),
//      un formulario corto: el servicio, el mes (el del inicio o el del fin), la fecha del acta, el total (leído del
//      Word si está; si no, escrito y revisado), las matrículas o «sin equipo». Nunca se inventa un ítem con el total.
//   4. El nombre se puede editar (un acta de APPLUS puede traer el nombre de una persona: se propone uno neutro).
//   5. Antes de guardar se revisa contra lo ya guardado (decidirCaptura): la misma acta (el mismo Word) no se guarda dos
//      veces; si hay otra vigente que se cruza, se avisa y se ofrece «Reemplaza a «X»»: SOLO si él lo marca, la anterior
//      pasa a Anulada en el MISMO guardado (respuesta 11.2: nada se anula solo). Un mes anterior al pasado pide confirmar
//      (decisión 3: de aquí en adelante).
//   6. «Guardar N» → «Sí, guardar» (dos pasos, como 99 §244), con el estado inicial elegido (Preparada, Enviada o
//      Aprobada). «Reemplazar por otra versión» (p. ej. la FIRMADA) es la misma subida con el aliado, el estado y la
//      casilla «Reemplaza a» ya puestos y los datos de la anterior copiados: lo firmado entra sin contarse dos veces.
//   7. (1.ª revisión de 99 §245) El Word con el contrato de OTRO aliado no se guarda; sin el del aliado, se avisa. La
//      confirmación dice si una Enviada o Aprobada que se reemplaza pasa de lo facturado a lo preparado, y si dos actas
//      de la misma subida reemplazan a la misma o parecen la misma (esa segunda no se guarda).
// Todo el texto de los archivos se pinta con textContent (nunca como HTML). Archivo NUEVO (G-006).
// ══════════════════════════════════════════════════════════════════════════════

import { ETIQUETA_ESTADO, ErrorActa, esZip, esIso, huellaBytes, inflarConFlujos, leerHojaXlsx, fechaDMA } from '../../domain/facturacion_actas.js';
import {
  ALIADOS_ACTAS, TOPES_ALIADO, ESTADOS_AL_SUBIR, ESTADOS_FACTURADOS, TEXTOS_ACTAS_ALIADOS, decidirCaptura, idActaAliado, formatoPesos, textoMes,
  aliadoPorId, posiblesDuplicadas
} from '../../domain/facturacion_actas_aliados.js';
import {
  leerResumenAliado, datosDeSubida, datosSinExcel, emparejarSubida, xmlDelWord, totalDelWord, periodoPropuesto, esMesViejo, revisarAliadoDelWord
} from '../../domain/facturacion_actas_aliados_lector.js';

/** Topes de una subida: actas a la vez y bytes de cada archivo (4 partes de 900 KB: unos 3,5 MB). */
const TOPES_SUBIDA = Object.freeze({ actas: 30, bytesArchivo: TOPES_ALIADO.parte * TOPES_ALIADO.partesPorArchivo });

// ── Ayudas puras ───────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Un total escrito por él → centavos (entero), o NaN. Acepta pesos con o sin «$», con puntos de miles y coma decimal (la
 * forma colombiana), sin puntos, o con un punto decimal de 1 o 2 cifras.
 */
export function centavosDeTexto(v) {
  let s = String(v == null ? '' : v).replace(/[$\s]/g, '');   // \s incluye el espacio que no parte línea
  if (!s) return NaN;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s) || /^\d+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
/** Centavos → el texto que se escribe en el campo (puntos de miles y, si hay centavos, coma decimal). */
export const textoDeCentavos = (c) => (Number.isSafeInteger(c) ? formatoPesos(c).replace(/^\$\s/, '') : '');
/**
 * El nombre neutro que se propone para un acta de APPLUS que no trae el nombre del generador (puede traer el de una
 * persona), con el detalle si lo escribió («Acta APPLUS Brigada Ingeniero suministrado 2026-11»: 1.ª revisión de 99 §245,
 * para no confundirla con la Brigada del mismo mes).
 */
export function nombreNeutro(generador, tipo, periodo, detalle = '') {
  const a = aliadoPorId(generador);
  const det = String(detalle || '').replace(/\s+/g, ' ').trim().slice(0, TOPES_ALIADO.detalle);
  return ['Acta', a ? a.etiqueta : 'del aliado', generador === 'applus' ? (tipo === 'PRUEBAS' ? 'Pruebas' : 'Brigada') : '', det, periodo || ''].filter(Boolean).join(' ');
}
/** ¿Se puede guardar esta acta? Revisada, con datos e id, sin bloqueos, no guardada y, si es de un mes viejo, confirmada. */
export const actaGuardable = (a) => !!(a && a.revisada && a.datos && a.id && !a.bloqueos.length && !a.guardada && (!a.mesViejo || a.confirmarViejo));
/** La que se anula al guardar: SOLO la que él marcó en «Reemplaza a» (respuesta 11.2: nada se anula solo); si no, null. */
export const anularDe = (a) => (a && a.reemplazaA ? (a.opciones || []).find((x) => x.id === a.reemplazaA) || null : null);
/** Cuántos equipos dice el nombre del generador («<matrícula>+N_aaaa-mm»: N + 1), o 0. */
const equiposDelNombre = (nombre) => { const m = /\+(\d{1,3})_\d{4}-\d{2}$/.exec(String(nombre || '')); return m ? Number(m[1]) + 1 : 0; };
/**
 * Lo que la confirmación dice además de «¿Guardar N actas…?» (1.ª revisión de 99 §245) y qué actas NO se guardan:
 *   · la que reemplaza una Enviada o Aprobada con un estado que no cuenta como facturado (ese dinero pasa a «preparado»);
 *   · dos de la misma subida que reemplazan a LA MISMA: la segunda no se guarda (la base la negaría);
 *   · dos de la misma subida que parecen la misma acta (posiblesDuplicadas): solo se avisa.
 * @param {object[]} listas  las actas que se van a guardar (actaGuardable), en orden
 * @param {string} estado    el estado con que se guardan
 * @returns {{avisos: string[], noGuardar: Map<number, string>}}  noGuardar: k del acta → por qué
 */
export function avisosDelLote(listas, estado) {
  const avisos = []; const noGuardar = new Map(); const usadas = new Map();
  for (const a of listas || []) {
    const x = anularDe(a);
    if (!x) continue;
    if (usadas.has(x.id)) { noGuardar.set(a.k, 'Otra acta de esta subida («' + usadas.get(x.id) + '») ya reemplaza a «' + x.nombre + '»: marque solo una.'); continue; }
    usadas.set(x.id, a.nombre);
    if (ESTADOS_FACTURADOS.includes(x.estado) && !ESTADOS_FACTURADOS.includes(estado)) {
      avisos.push('«' + x.nombre + '» está ' + (ETIQUETA_ESTADO[x.estado] || x.estado) + ' (cuenta como facturada) y la que la reemplaza queda «' + (ETIQUETA_ESTADO[estado] || estado)
        + '»: ese valor pasa de lo facturado a lo preparado sin enviar. Si la nueva ya se envió, elija ese estado arriba.');
    }
  }
  const vistas = (listas || []).filter((a) => a && a.datos && !noGuardar.has(a.k)).map((a) => ({ ...a.datos, id: String(a.k), estado, coleccion: 'aliados' }));
  const dup = posiblesDuplicadas(vistas);
  if (dup.size) avisos.push('Entre las que va a guardar, ' + (listas || []).filter((a) => dup.has(String(a.k))).map((a) => '«' + a.nombre + '»').join(', ') + ' parecen la misma acta (posible duplicado): revíselas.');
  for (const k of noGuardar.keys()) avisos.push(noGuardar.get(k));
  return { avisos, noGuardar };
}
/** El nombre que pone el generador de APPLUS: «Acta_Applus_<Brigada|Pruebas>_<equipo>_<aaaa-mm>». */
const RE_NOMBRE_APPLUS = /^Acta_Applus_(Brigada|Pruebas)_.+_\d{4}-(0[1-9]|1[0-2])$/i;
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const minuscula = (t) => { const s = String(t || ''); return /^\p{Lu}\p{Ll}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; };
const tamano = (n) => (n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const resumenOpcion = (x) => ({ id: x.id, nombre: x.nombre, estado: x.estado, periodo: x.periodo, generador: x.generador, tipo: x.tipo });

function el(tag, clase, texto, attrs = {}) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  return e;
}
const mensaje = (clase, texto, rol) => el('p', 'fac-mensaje' + (clase ? ' fac-mensaje--' + clase : ''), texto, rol ? { role: rol } : {});
function lista(filas) {
  const dl = el('dl', 'fac-dl');
  for (const [dt, dd] of filas) if (dd != null && dd !== '') dl.append(el('dt', null, dt), el('dd', null, dd));
  return dl;
}
/** Un campo con su rótulo: el control lleva el id y la clase de los selectores de Facturación. */
function campo(rotulo, control, nota) {
  const c = el('div', 'fac-campo');
  c.append(el('label', null, rotulo, { for: control.id }), control);
  if (nota) c.appendChild(el('span', 'fac-nota', nota));
  return c;
}
function casilla(id, rotulo, marcada, attrs = {}) {
  const c = el('div', 'fac-campo');
  const i = el('input', null, null, { type: 'checkbox', id, ...attrs });
  i.checked = !!marcada;
  c.append(i, el('label', null, rotulo, { for: id }));
  return c;
}

/**
 * Abre la subida dentro de `caja` (la de la pestaña «Actas por mes»).
 * @param {HTMLElement} caja
 * @param {object} o
 * @param {object} o.repo         el repositorio de los aliados (data/facturacion_actas_aliados.js)
 * @param {object|null} [o.reemplazar]  el acta (vista) que se reemplaza por otra versión, o null
 * @param {string} o.hoy          'aaaa-mm-dd' (para el aviso del mes anterior)
 * @param {Function} [o.alCerrar] al cancelar
 * @param {Function} [o.alGuardar] (texto) al terminar de guardar todo
 */
export function abrirSubida(caja, { repo, reemplazar = null, hoy = '', inflar = inflarConFlujos, alCerrar = () => {}, alGuardar = () => {} } = {}) {
  const st = {
    aliado: reemplazar ? reemplazar.generador : '',
    leyendo: false, error: '', actas: [], ignorados: [],
    estado: reemplazar && ESTADOS_AL_SUBIR.includes(reemplazar.estado) ? reemplazar.estado : 'preparada',
    confirmar: false, guardando: false, progreso: '', resultado: ''
  };
  const vivo = el('p', 'fac-vivo', '', { role: 'status', 'aria-live': 'polite' });
  const sec = el('section', 'fac-previa', null, { 'aria-labelledby': 'suTitulo' });
  const entrada = el('input', 'fac-archivo', null, { type: 'file', multiple: true, accept: '.docx,.xlsx', 'aria-label': 'Word y Excel de las actas (.docx y .xlsx)', hidden: true });
  const cuerpo = el('div');
  const pie = el('div');
  sec.append(cuerpo, pie);
  // Todo vive en una raíz PROPIA (con sus escuchadores): al abrir otra subida en la misma caja, esta se va entera.
  const raiz = el('div');
  raiz.append(vivo, sec, entrada);
  caja.replaceChildren(raiz);
  const anunciar = (t) => { vivo.textContent = ''; setTimeout(() => { vivo.textContent = t; }, 30); };
  const enfocar = (sel, subir) => setTimeout(() => {
    const n = sel && raiz.querySelector(sel);
    try { if (n) { if (subir) n.scrollIntoView({ block: 'start' }); n.focus(subir ? { preventScroll: true } : undefined); } } catch (_) { /* nada */ }
  }, 0);
  const valor = (id) => { const n = raiz.querySelector('#' + id); return n ? (n.type === 'checkbox' ? n.checked : n.value) : undefined; };

  /** Antes de volver a pintar: lo escrito en cada acta (nombre y formulario) queda en su estado, para no perderlo. */
  function capturar() {
    for (const a of st.actas) {
      const n = valor('su-' + a.k + '-nombre');
      if (n != null) a.nombreEscrito = String(n);
      leerFormulario(a);
    }
  }
  const guardable = actaGuardable;

  // ── Leer lo elegido ──
  async function leerArchivos(files) {
    st.leyendo = true; st.error = ''; st.actas = []; st.ignorados = []; st.confirmar = false; st.resultado = '';
    pintar();
    try {
      const leidos = [];
      for (const f of files) {
        if (f.size > TOPES_SUBIDA.bytesArchivo) { st.ignorados.push({ nombre: f.name, motivo: 'pesa más de 3,5 MB (lo más que SGM guarda de un archivo): avísele a Claude' }); continue; }
        leidos.push({ nombre: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      }
      const { pares, ignorados } = emparejarSubida(leidos);
      st.ignorados.push(...ignorados);
      if (pares.length > TOPES_SUBIDA.actas) throw new ErrorActa('Eligió ' + pares.length + ' actas: suba como mucho ' + TOPES_SUBIDA.actas + ' a la vez.');
      if (reemplazar && pares.length > 1) throw new ErrorActa('Para reemplazar un acta, elija solo el Word de la nueva versión (y, si lo tiene, su Excel).');
      for (let k = 0; k < pares.length; k++) st.actas.push(await prepararActa(pares[k], k));
      for (const a of st.actas) if (a.modo === 'excel' && a.datosExcel) await revisar(a);
      if (!pares.length) st.error = 'En lo que eligió no hay actas: elija el Word (.docx) de cada acta y, si lo tiene, su Excel (.xlsx).';
      anunciar(pares.length ? (pares.length === 1 ? 'Se leyó 1 acta.' : 'Se leyeron ' + pares.length + ' actas.') + ' Revise la vista previa antes de guardar.' : 'No se encontraron actas.');
    } catch (e) {
      st.error = e instanceof ErrorActa ? e.message : 'No se pudieron leer los archivos: ' + String((e && e.message) || 'error desconocido').replace(/[.\s]+$/, '') + '.';
      st.actas = [];
      anunciar('No se pudieron leer los archivos.');
    }
    st.leyendo = false;
    pintar();
    enfocar('#suTitulo');
  }

  async function prepararActa(par, k) {
    const a = {
      k, nombre: par.nombre, docx: null, xlsx: null, totalWord: null, modo: 'excel', datosExcel: null, form: null,
      avisosBase: [], bloqueosBase: [], avisos: [], bloqueos: [], revisada: false, revisando: false, datos: null, id: '', decision: null,
      opciones: [], reemplazaA: '', mesViejo: false, confirmarViejo: false, guardada: false, errorGuardar: '', nombrePropuesto: '', nombreEscrito: null
    };
    if (par.repetidos.length) a.bloqueosBase.push('Vienen dos archivos con el mismo nombre (' + par.repetidos.map((x) => '.' + x).join(', ') + '): elija solo uno de cada uno.');
    if (!par.docx) a.bloqueosBase.push('Falta el Word (.docx) del acta: cada acta se guarda con su Word.');
    else {
      if (!esZip(par.docx.bytes)) a.bloqueosBase.push('El Word no es un archivo .docx válido.');
      a.docx = { nombre: par.docx.nombre, bytes: par.docx.bytes, huella: await huellaBytes(par.docx.bytes) };
      let xml = '';
      try { xml = await xmlDelWord(par.docx.bytes, { inflar }); } catch (_) { xml = ''; }
      a.totalWord = totalDelWord(xml);
      // ¿El Word es del aliado elegido? (con o sin Excel: el contrato de otro aliado BLOQUEA; sin el suyo, se avisa)
      const rc = revisarAliadoDelWord(st.aliado, xml);
      a.bloqueosBase.push(...rc.bloqueos); a.avisosBase.push(...rc.avisos);
    }
    let resumen = null;
    if (par.xlsx) {
      a.xlsx = { nombre: par.xlsx.nombre, bytes: par.xlsx.bytes };
      try {
        resumen = leerResumenAliado((await leerHojaXlsx(par.xlsx.bytes, { inflar })).celdas);
      } catch (e) {
        if (!(e instanceof ErrorActa)) throw e;
        resumen = { etiquetas: {}, equipos: [], errores: [e.message], avisos: [] };
      }
      const r = datosDeSubida({ generador: st.aliado, resumen, nombre: par.nombre, totalWord: a.totalWord });
      if (r.necesitaFormulario) { a.modo = 'form'; a.avisosBase.push(r.bloqueos[0]); } else {
        a.avisosBase.push(...r.avisos); a.bloqueosBase.push(...r.bloqueos);
        a.datosExcel = r.datos;
      }
    } else a.modo = 'form';
    if (a.modo === 'form') a.form = formInicial(a, resumen);
    // El nombre: el del archivo; en APPLUS, si no es el del generador («Acta_Applus_<Brigada|Pruebas>_<equipo>_<mes>»), uno
    // neutro: un acta hecha a mano puede traer el nombre de una persona.
    const propio = st.aliado === 'applus' && !RE_NOMBRE_APPLUS.test(par.nombre);
    a.nombrePropuesto = propio ? nombreNeutro(st.aliado, a.form ? a.form.tipo : (a.datosExcel && a.datosExcel.tipo), a.datosExcel ? a.datosExcel.periodo : '') : par.nombre;
    a.avisos = [...a.avisosBase]; a.bloqueos = [...a.bloqueosBase];
    return a;
  }

  function formInicial(a, resumen) {
    const r = reemplazar;
    const desdeR = r && esIso(r.servicioDesde) ? r.servicioDesde : '';
    const primera = resumen && resumen.matriculaArriba ? resumen.matriculaArriba : '';
    const matriculas = r ? (r.equipos || []).map((e) => e.matricula).join('\n') : primera;
    return {
      tipo: r ? r.tipo : (st.aliado === 'applus' ? (/pruebas|predictiv/i.test(a.nombre) ? 'PRUEBAS' : 'BRIGADA') : 'ACTA'),
      detalle: r ? (r.detalle || '') : '',
      desde: desdeR, hasta: r && esIso(r.servicioHasta) ? r.servicioHasta : '',
      mes: r && desdeR && r.periodo !== desdeR.slice(0, 7) ? 'fin' : (r ? 'inicio' : 'propuesto'),
      fechaActa: r && esIso(r.fechaActa) ? r.fechaActa : '',
      total: a.totalWord ? textoDeCentavos(a.totalWord.centavos) : (r ? textoDeCentavos(r.totalCentavos) : ''),
      delWord: !!a.totalWord, totalRevisado: false,
      matriculas, matriculasPrevias: r ? matriculas : null,
      sinEquipo: r ? !(r.equipos || []).length : false
    };
  }

  /** Lee el formulario de un acta desde la pantalla (lo escrito queda en su estado); sin formulario a la vista, nada. */
  function leerFormulario(a) {
    const f = a.form;
    if (!f || !raiz.querySelector('[data-su-form="' + a.k + '"]')) return;
    const id = (c) => 'su-' + a.k + '-' + c;
    if (st.aliado === 'applus') { f.tipo = valor(id('tipo')) || f.tipo; f.detalle = String(valor(id('detalle')) || ''); }
    f.desde = String(valor(id('desde')) || ''); f.hasta = String(valor(id('hasta')) || '');
    f.mes = String(valor(id('mes')) || f.mes);
    f.fechaActa = String(valor(id('fecha')) || '');
    f.total = String(valor(id('total')) || '');
    if (!f.delWord) f.totalRevisado = !!valor(id('revisado'));
    f.matriculas = String(valor(id('mats')) || '');
    f.sinEquipo = !!valor(id('sin'));
  }

  /** Arma los datos del acta, su id y la revisa contra lo ya guardado (decidirCaptura). */
  async function revisar(a) {
    a.revisando = true; a.revisada = false; a.datos = null; a.id = ''; a.decision = null; a.opciones = []; a.mesViejo = false; a.errorGuardar = '';
    a.avisos = [...a.avisosBase]; a.bloqueos = [...a.bloqueosBase];
    let datos = null;
    if (a.modo === 'excel') datos = a.datosExcel ? { ...a.datosExcel } : null;
    else {
      const f = a.form;
      const centavos = centavosDeTexto(f.total);
      const periodo = f.mes === 'inicio' ? f.desde.slice(0, 7) : f.mes === 'fin' ? f.hasta.slice(0, 7) : periodoPropuesto(st.aliado, f.tipo, f.desde, f.hasta);
      let nombre = a.nombreEscrito != null ? a.nombreEscrito : (a.nombrePropuesto || a.nombre);
      // El nombre neutro propuesto (APPLUS) se completa con el tipo y el mes, si él no lo cambió.
      if (a.nombrePropuesto && a.nombrePropuesto !== a.nombre && nombre === a.nombrePropuesto) {
        a.nombrePropuesto = nombreNeutro(st.aliado, f.tipo, /^\d{4}-\d{2}$/.test(periodo) ? periodo : '', f.detalle);
        nombre = a.nombrePropuesto;
        a.nombreEscrito = nombre;
      }
      const r = datosSinExcel({
        generador: st.aliado, tipo: f.tipo, detalle: f.detalle, servicioDesde: f.desde, servicioHasta: f.hasta, periodo, fechaActa: f.fechaActa,
        nombre, totalCentavos: centavos, matriculas: f.matriculas, sinEquipo: f.sinEquipo
      });
      a.avisos.push(...r.avisos); a.bloqueos.push(...r.bloqueos);
      if (!f.delWord && !f.totalRevisado && Number.isSafeInteger(centavos)) a.bloqueos.push('Falta marcar «Revisé el total» (no se encontró en el Word, así que se guarda el que usted escribió).');
      if (a.totalWord && Number.isSafeInteger(centavos) && centavos !== a.totalWord.centavos) a.avisos.push('El total escrito (' + formatoPesos(centavos) + ') no es el que dice el Word (' + formatoPesos(a.totalWord.centavos) + '): revíselo.');
      datos = r.datos;
      // CDM, TYS o Moto con «+N» y un Excel de antes de 99 §246: traía solo el primer equipo; el nombre dice cuántos son.
      const dice = equiposDelNombre(a.nombre);
      if (datos && dice && !f.sinEquipo && datos.equipos.length < dice) a.avisos.push('El nombre del acta dice que son ' + dice + ' equipos y escribió ' + datos.equipos.length + ': revise las matrículas.');
      // «Reemplazar por otra versión» con las mismas matrículas: se conservan los equipos de la anterior con sus ítems.
      if (datos && reemplazar && f.matriculasPrevias != null && f.matriculas === f.matriculasPrevias && !f.sinEquipo && (reemplazar.equipos || []).length) {
        datos = { ...datos, equipos: reemplazar.equipos.map((e) => ({ matricula: e.matricula, ot: e.ot || '', items: (e.items || []).map((i) => ({ id: i.id, cantidad: i.cantidad, precio: i.precio })) })) };
      }
    }
    if (datos && a.docx && !a.bloqueos.length) {
      a.mesViejo = esMesViejo(datos.periodo, hoy);
      a.datos = datos;
      a.id = await idActaAliado(datos, a.docx.huella);
      try {
        const [existente, registradas] = await Promise.all([repo.porId(a.id), repo.cruzables({ generador: datos.generador, periodo: datos.periodo })]);
        const dec = decidirCaptura({ id: a.id, datos, existente, registradas });
        a.decision = dec;
        if (dec.caso === 'A') a.bloqueos.push(dec.mensaje);
        else if (dec.caso === 'C') a.avisos.push(dec.mensaje.replace(TEXTOS_ACTAS_ALIADOS.esperaClic, '').trim() + ' Revise que no se cuente dos veces: si esta la reemplaza (por ejemplo, es la versión firmada), márquelo abajo.');
        else if (dec.caso === 'B') a.avisos.push(dec.mensaje.replace(TEXTOS_ACTAS_ALIADOS.ofrecerAnular, '').trim() + ' Si esta la reemplaza, márquelo abajo.');
        else if (dec.caso === 'D') a.avisos.push(dec.mensaje);
        const vistas = new Map();
        for (const x of [...(dec.cruzadas || []), ...(dec.ofrecerAnular || []), ...(reemplazar ? [resumenOpcion(reemplazar)] : [])]) {
          if (x && x.id && x.estado !== 'anulada' && x.generador === datos.generador && !vistas.has(x.id)) vistas.set(x.id, x);
        }
        a.opciones = [...vistas.values()];
        if (reemplazar && vistas.has(reemplazar.id)) a.reemplazaA = reemplazar.id;
        else if (!vistas.has(a.reemplazaA)) a.reemplazaA = '';
      } catch (e) {
        a.bloqueos.push('No se pudo revisar contra lo ya guardado (' + minuscula(String((e && e.message) || 'error desconocido').replace(/[.\s]+$/, '')) + '): pulse «Revisar de nuevo».');
      }
    }
    a.revisando = false;
    a.revisada = true;
  }

  // ── Guardar ──
  async function guardar() {
    const lote = st.actas.filter(guardable);
    if (!lote.length || st.guardando) return;
    capturar();
    st.guardando = true; st.resultado = '';
    let hechas = 0; let anuladas = 0; const fallas = [];
    const { noGuardar } = avisosDelLote(lote, st.estado);
    for (let i = 0; i < lote.length; i++) {
      const a = lote[i];
      st.progreso = `Guardando ${i + 1} de ${lote.length}…`;
      anunciar(st.progreso);
      pintarPie();
      const nombre = String(a.nombreEscrito != null ? a.nombreEscrito : (a.nombrePropuesto || a.nombre)).replace(/\s+/g, ' ').trim().slice(0, TOPES_ALIADO.texto);
      if (!nombre) { a.errorGuardar = 'Escriba el nombre del acta.'; fallas.push(a); continue; }
      if (noGuardar.has(a.k)) { a.errorGuardar = noGuardar.get(a.k); fallas.push(a); continue; }
      const anular = anularDe(a);
      try {
        await repo.guardar({
          id: a.id, datos: { ...a.datos, nombre }, archivos: { docx: a.docx.bytes, ...(a.xlsx ? { xlsx: a.xlsx.bytes } : {}) },
          estado: st.estado, origen: 'subida', anular
        });
        a.guardada = true; hechas++;
        if (anular) anuladas++;
      } catch (e) {
        a.errorGuardar = e && e.codigo === 'repetida' ? TEXTOS_ACTAS_ALIADOS.yaGuardada + ': no se guardó otra vez.' : ((e && e.message) || 'No se pudo guardar.');
        fallas.push(a);
      }
    }
    st.guardando = false; st.confirmar = false; st.progreso = '';
    const texto = `Listo: se ${hechas === 1 ? 'guardó 1 acta' : 'guardaron ' + hechas + ' actas'} con estado «${ETIQUETA_ESTADO[st.estado]}»`
      + (anuladas ? (anuladas === 1 ? '; la que reemplaza quedó Anulada' : '; las ' + anuladas + ' que reemplazan quedaron Anuladas') : '') + '.';
    if (!fallas.length) {
      caja.textContent = '';
      await alGuardar(texto);
      return;
    }
    st.resultado = `Se ${hechas === 1 ? 'guardó 1' : 'guardaron ' + hechas} de ${lote.length}; ${fallas.length === 1 ? '1 no se pudo guardar' : fallas.length + ' no se pudieron guardar'} (abajo dice por qué). Puede volver a intentarlo.`;
    anunciar(st.resultado);
    pintar();
    enfocar('#suTitulo', true);
  }

  // ── Pantalla ──
  function articulo(a) {
    const art = el('article', 'fac-acta' + (a.guardada ? '' : (a.bloqueos.length ? ' fac-acta--bloqueada' : '')), null, { 'aria-label': a.nombre });
    art.appendChild(el('h4', 'fac-acta-titulo', a.nombre));
    const id = (c) => 'su-' + a.k + '-' + c;
    if (a.guardada) { art.appendChild(mensaje('ok', 'Guardada.', 'status')); return art; }
    art.appendChild(lista([
      ['Archivos', [a.docx ? 'Word ' + tamano(a.docx.bytes.length) : 'sin Word', a.xlsx ? 'Excel ' + tamano(a.xlsx.bytes.length) : 'sin Excel'].join(' · ')],
      ['Total que dice el Word', a.totalWord ? formatoPesos(a.totalWord.centavos) : 'no se encontró']
    ]));
    const nombre = el('input', 'fac-select', null, { type: 'text', id: id('nombre'), maxlength: String(TOPES_ALIADO.texto), value: a.nombreEscrito != null ? a.nombreEscrito : (a.nombrePropuesto || a.nombre), style: 'min-width:min(100%,22rem)' });
    art.appendChild(campo('Nombre del acta', nombre, a.nombrePropuesto && a.nombrePropuesto !== a.nombre ? 'Se propone un nombre sin datos personales; puede cambiarlo.' : ''));
    if (a.modo === 'form') art.appendChild(formulario(a));
    if (a.revisando) art.appendChild(mensaje('', 'Revisando…', 'status'));
    else if (a.revisada && a.datos) {
      art.appendChild(lista([
        ['Mes del servicio', textoMes(a.datos.periodo)],
        ['Servicio', fechaDMA(a.datos.servicioDesde) + ' a ' + fechaDMA(a.datos.servicioHasta)],
        ['Fecha del acta', fechaDMA(a.datos.fechaActa)],
        ['Equipos', a.datos.equipos.length ? String(a.datos.equipos.length) + (a.datos.equipos.some((e) => !e.items.length) ? ' (sin ítems: subida a mano)' : '') : 'sin equipo'],
        ['Total que se guarda', formatoPesos(a.datos.totalCentavos)]
      ]));
    }
    art.appendChild(el('p', 'fac-nota', '', { id: id('estado') }));
    for (const b of a.bloqueos) art.appendChild(mensaje('error', 'No se guarda: ' + minuscula(b)));
    for (const x of a.avisos) art.appendChild(mensaje('aviso', x, 'note'));
    if (a.revisada && a.datos && a.mesViejo) {
      art.appendChild(mensaje('aviso', TEXTOS_ACTAS_ALIADOS.mesViejo, 'note'));
      art.appendChild(casilla(id('viejo'), 'Sí, cargar esta acta de un mes anterior', a.confirmarViejo, { 'data-su-campo': 'viejo', 'data-k': a.k }));
    }
    if (a.revisada && a.opciones.length && !a.bloqueos.length) {
      const grupo = el('fieldset', 'fac-cambio');
      grupo.appendChild(el('legend', 'fac-nota', 'Reemplaza a (la que marque pasa a Anulada en el mismo guardado; nada se borra):'));
      const radio = (valorR, rotulo, i) => {
        const c = el('div', 'fac-campo');
        const r = el('input', null, null, { type: 'radio', name: id('reemp'), id: id('reemp-' + i), value: valorR, 'data-su-campo': 'reemp', 'data-k': a.k });
        r.checked = a.reemplazaA === valorR;
        c.append(r, el('label', null, rotulo, { for: id('reemp-' + i) }));
        return c;
      };
      grupo.appendChild(radio('', 'No reemplaza a ninguna', 0));
      a.opciones.forEach((x, i) => grupo.appendChild(radio(x.id, '«' + x.nombre + '» (' + [textoMes(x.periodo), ETIQUETA_ESTADO[x.estado]].filter(Boolean).join(' · ') + ')', i + 1)));
      art.appendChild(grupo);
    }
    if (a.errorGuardar) art.appendChild(mensaje('error', a.errorGuardar, 'alert'));
    if (a.modo === 'excel' && a.datosExcel && a.revisada && a.bloqueos.some((b) => /Revisar de nuevo/.test(b))) {
      const b = el('div', 'fac-acciones');
      b.appendChild(el('button', 'btn btn--ghost btn--sm', 'Revisar de nuevo', { type: 'button', 'data-su': 'revisar', 'data-k': a.k, disabled: st.guardando }));
      art.appendChild(b);
    }
    return art;
  }

  function formulario(a) {
    const f = a.form;
    const id = (c) => 'su-' + a.k + '-' + c;
    const caja2 = el('div', 'fac-cambio', null, { 'data-su-form': a.k });
    caja2.appendChild(el('p', 'fac-nota', 'Sin el Excel completo del generador: escriba los datos del acta y pulse «Revisar esta acta». Las matrículas quedan sin ítems; nunca se inventa un ítem con el total.'));
    if (st.aliado === 'applus') {
      const tipo = el('select', 'fac-select', null, { id: id('tipo') });
      for (const [v, t] of [['BRIGADA', 'Brigada (también el ingeniero suministrado)'], ['PRUEBAS', 'Pruebas (mantenimiento predictivo)']]) tipo.appendChild(el('option', null, t, { value: v, selected: f.tipo === v }));
      caja2.appendChild(campo('Tipo de acta', tipo));
      caja2.appendChild(campo('Detalle', el('input', 'fac-select', null, { type: 'text', id: id('detalle'), maxlength: String(TOPES_ALIADO.detalle), value: f.detalle, placeholder: 'Ej.: Ingeniero suministrado' })));
    }
    caja2.appendChild(campo('Servicio desde', el('input', 'fac-select', null, { type: 'date', id: id('desde'), value: f.desde })));
    caja2.appendChild(campo('Servicio hasta', el('input', 'fac-select', null, { type: 'date', id: id('hasta'), value: f.hasta })));
    const mes = el('select', 'fac-select', null, { id: id('mes') });
    const propuesto = st.aliado === 'applus' ? 'el del fin del servicio en Brigada, el del inicio en Pruebas' : 'el del inicio del servicio';
    for (const [v, t] of [['propuesto', 'El de siempre (' + propuesto + ')'], ['inicio', 'El mes del inicio del servicio'], ['fin', 'El mes del fin del servicio']]) mes.appendChild(el('option', null, t, { value: v, selected: f.mes === v }));
    caja2.appendChild(campo('Mes del servicio', mes));
    caja2.appendChild(campo('Fecha del acta', el('input', 'fac-select', null, { type: 'date', id: id('fecha'), value: f.fechaActa })));
    caja2.appendChild(campo('Total del acta', el('input', 'fac-select', null, { type: 'text', id: id('total'), inputmode: 'decimal', value: f.total }),
      f.delWord ? 'Leído del Word.' : 'No se encontró en el Word: escríbalo como sale en el acta.'));
    if (!f.delWord) caja2.appendChild(casilla(id('revisado'), 'Revisé el total', f.totalRevisado));
    const mats = el('textarea', 'fac-select', null, { id: id('mats'), rows: '3', style: 'min-width:min(100%,22rem)' });
    mats.value = f.matriculas;
    caja2.appendChild(campo('Matrículas (una por línea)', mats));
    caja2.appendChild(casilla(id('sin'), 'Sin equipo (por ejemplo, el ingeniero suministrado)', f.sinEquipo));
    const b = el('div', 'fac-acciones');
    b.appendChild(el('button', 'btn btn--ghost btn--sm', a.revisada ? 'Revisar de nuevo' : 'Revisar esta acta', { type: 'button', 'data-su': 'revisar', 'data-k': a.k, disabled: st.guardando || a.revisando }));
    caja2.appendChild(b);
    return caja2;
  }

  function pintar() {
    cuerpo.textContent = '';
    const titulo = reemplazar ? 'Reemplazar «' + reemplazar.nombre + '» por otra versión' : 'Subir actas';
    cuerpo.appendChild(el('h3', 'fac-panel-titulo', titulo, { id: 'suTitulo', tabindex: '-1' }));
    cuerpo.appendChild(el('p', 'fac-nota', 'Elija el aliado y después el Word (.docx) de cada acta y, si lo tiene, su Excel «Resumen_…» (.xlsx): se emparejan por el nombre. '
      + 'Con el Excel completo del generador, los equipos y el total salen de él; sin Excel (COMULSA, el ingeniero suministrado de APPLUS) se llena un formulario corto. '
      + 'Lo acordado es cargar solo las actas de aquí en adelante.'));
    if (reemplazar) {
      cuerpo.appendChild(el('p', 'fac-nota', 'La nueva versión (por ejemplo, la firmada) queda con el estado de la anterior («' + (ETIQUETA_ESTADO[reemplazar.estado] || reemplazar.estado)
        + '») y la anterior pasa a Anulada en el mismo guardado. Si el Word nuevo no trae Excel, se copian los datos de la anterior y puede corregirlos. Nada se borra.'));
    }
    const sel = el('select', 'fac-select', null, { id: 'suAliado', 'data-su-campo': 'aliado', disabled: !!reemplazar || st.leyendo || st.guardando });
    sel.appendChild(el('option', null, 'Elija el aliado…', { value: '' }));
    for (const x of ALIADOS_ACTAS) if (x.coleccion === 'aliados') sel.appendChild(el('option', null, x.etiqueta, { value: x.id, selected: st.aliado === x.id }));
    cuerpo.appendChild(campo('Aliado', sel));
    const ut = el('p', 'fac-nota');
    ut.append('Las actas de la UT CIDET-CDM se registran en su pestaña: ', el('a', null, 'Actas y pendientes · UT CIDET-CDM', { href: '#tab=actas-cidet' }), '.');
    cuerpo.appendChild(ut);
    const acc = el('div', 'fac-acciones');
    acc.append(
      el('button', 'btn btn--primary btn--sm', st.actas.length ? 'Elegir otros archivos' : 'Elegir archivos', { type: 'button', 'data-su': 'elegir', disabled: !st.aliado || st.leyendo || st.guardando }),
      el('button', 'btn btn--ghost btn--sm', 'Cancelar', { type: 'button', 'data-su': 'cancelar', disabled: st.guardando })
    );
    cuerpo.appendChild(acc);
    if (st.leyendo) cuerpo.appendChild(mensaje('', 'Leyendo los archivos…', 'status'));
    if (st.error) cuerpo.appendChild(mensaje('error', st.error, 'alert'));
    if (st.resultado) cuerpo.appendChild(mensaje('error', st.resultado, 'alert'));
    if (st.actas.length) {
      const pend = st.actas.filter((a) => !a.guardada);
      cuerpo.appendChild(el('p', 'fac-nota', `${plural(pend.length, 'acta por guardar', 'actas por guardar')}: ${plural(pend.filter(guardable).length, 'lista', 'listas')}.`));
      const cont = el('div', 'fac-actas');
      for (const a of st.actas) cont.appendChild(articulo(a));
      cuerpo.appendChild(cont);
    }
    if (st.ignorados.length) {
      cuerpo.appendChild(el('h4', 'fac-subtitulo', 'Archivos que no se tomaron en cuenta'));
      const ul = el('ul', 'fac-resumen');
      for (const x of st.ignorados) { const li = el('li'); li.append(el('span', 'fac-resumen-que', x.nombre), el('span', 'fac-motivo', x.motivo)); ul.appendChild(li); }
      cuerpo.appendChild(ul);
    }
    pintarPie();
  }

  function pintarPie() {
    pie.textContent = '';
    if (!st.actas.length) return;
    const listas = st.actas.filter(guardable);
    const c = el('div', 'fac-campo');
    c.appendChild(el('label', null, 'Estado con que se guardan', { for: 'suEstado' }));
    const sel = el('select', 'fac-select', null, { id: 'suEstado', 'data-su-campo': 'estado', disabled: st.guardando || st.confirmar });
    for (const e of ESTADOS_AL_SUBIR) sel.appendChild(el('option', null, ETIQUETA_ESTADO[e], { value: e, selected: e === st.estado }));
    c.appendChild(sel);
    pie.appendChild(c);
    const acc = el('div', 'fac-acciones');
    if (st.confirmar && listas.length) {
      const reemp = listas.filter((a) => anularDe(a)).length;
      pie.appendChild(el('p', 'fac-confirmar', `¿Guardar ${plural(listas.length, 'acta', 'actas')} con estado «${ETIQUETA_ESTADO[st.estado]}»? `
        + (reemp ? `${reemp === 1 ? 'La que reemplaza pasa' : 'Las ' + reemp + ' que reemplazan pasan'} a Anulada en el mismo guardado. ` : '')
        + (st.actas.filter((a) => !a.guardada).length > listas.length ? 'Las que dicen «No se guarda» (o no están revisadas) quedan por fuera. ' : '') + 'Nada se borra.', { id: 'suConfirmar', tabindex: '-1' }));
      for (const t of avisosDelLote(listas, st.estado).avisos) pie.appendChild(mensaje('aviso', t, 'note'));
      acc.append(
        el('button', 'btn btn--primary btn--sm', st.guardando ? (st.progreso || 'Guardando…') : 'Sí, guardar', { type: 'button', 'data-su': 'si', disabled: st.guardando, 'aria-describedby': 'suConfirmar' }),
        el('button', 'btn btn--ghost btn--sm', 'No, volver', { type: 'button', 'data-su': 'no', disabled: st.guardando })
      );
    } else {
      acc.append(el('button', 'btn btn--primary btn--sm', 'Guardar ' + plural(listas.length, 'acta', 'actas'), { type: 'button', 'data-su': 'pedir', disabled: !listas.length || st.guardando }));
    }
    pie.appendChild(acc);
  }

  // ── Eventos (un escuchador delegado; nombres data-su propios) ──
  raiz.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b || !raiz.contains(b) || !b.dataset.su) return;
    const que = b.dataset.su;
    if (que === 'elegir') { entrada.value = ''; entrada.click(); return; }
    if (que === 'cancelar') { caja.textContent = ''; alCerrar(); return; }
    if (que === 'revisar') {
      const a = st.actas.find((x) => String(x.k) === b.dataset.k);
      if (!a || a.revisando) return;
      capturar();
      a.revisando = true; pintar();
      await revisar(a);
      st.confirmar = false;
      pintar();
      enfocar('[data-su="revisar"][data-k="' + a.k + '"]');
      return;
    }
    if (que === 'pedir') { st.confirmar = true; pintarPie(); enfocar('#suConfirmar'); return; }
    if (que === 'no') { st.confirmar = false; pintarPie(); enfocar('[data-su="pedir"]'); return; }
    if (que === 'si') await guardar();
  });
  raiz.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t === entrada) { const fs = entrada.files ? [...entrada.files] : []; if (fs.length) leerArchivos(fs); return; }
    const c = t && t.dataset ? t.dataset.suCampo : '';
    if (c === 'aliado') { st.aliado = t.value; st.actas = []; st.ignorados = []; st.error = ''; st.confirmar = false; pintar(); enfocar('#suAliado'); return; }
    if (c === 'estado' && ESTADOS_AL_SUBIR.includes(t.value)) { st.estado = t.value; return; }
    const a = st.actas.find((x) => String(x.k) === t.dataset.k);
    if (!a) return;
    if (c === 'viejo') { a.confirmarViejo = !!t.checked; st.confirmar = false; pintarPie(); return; }
    if (c === 'reemp') { a.reemplazaA = t.value; st.confirmar = false; pintarPie(); }
  });
  // Si cambia el formulario de un acta ya revisada, hay que revisarla de nuevo antes de guardarla.
  raiz.addEventListener('input', (ev) => {
    const form = ev.target && ev.target.closest ? ev.target.closest('[data-su-form]') : null;
    if (!form) return;
    const a = st.actas.find((x) => String(x.k) === form.dataset.suForm);
    if (!a || !a.revisada) return;
    a.revisada = false; st.confirmar = false;
    const n = raiz.querySelector('#su-' + a.k + '-estado');
    if (n) n.textContent = 'Cambió el formulario: pulse «Revisar de nuevo» antes de guardar.';
    pintarPie();
  });

  pintar();
  enfocar('#suTitulo', true);
  return { cerrar() { caja.textContent = ''; } };
}
