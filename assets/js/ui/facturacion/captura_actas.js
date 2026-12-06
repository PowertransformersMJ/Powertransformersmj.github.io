// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · captura de las actas al pulsar «Generar» en un generador de SGM (99 §245)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §245): «necesito que las actas de conciliación que se generen en cada aliado estratégico se
// almacenen por mes en el módulo de producción». Decisión suya: «Solas y a mano»: al pulsar «Generar», el Word y el
// Excel del acta quedan guardados en SGM, en el MES DEL SERVICIO, como «Preparada».
// Cómo, sin tocar el programa del generador (assets/facturacion/<id>/app.jsx, 99 §240): generador.js monta el programa
// y luego llama a instalarCaptura, que ENVUELVE tres funciones de nivel superior del programa ya compilado
// (window.downloadBlob, window.generateDocx y window.generateXLSX; en Aceite, solo downloadBlob):
//   · En TODOS los envoltorios el original va PRIMERO y su valor vuelve INTACTO (la misma promesa en generateDocx). Si el
//     original lanza un error, se relanza el mismo. Lo que anota la captura va en try/catch: si falla, la descarga sale
//     igual. «Generar» SIEMPRE descarga, aunque la captura falle o tarde: lo de SGM corre después (setTimeout 0).
//   · Aliados (APPLUS, CDM G1, TYS G2/G3, Moto, PLS-RCO): la PRIMERA descarga de cualquiera de los dos archivos de una
//     generación guarda el PAR (los equipos, del payload; el resto, del Excel; el total, del que devuelve generateDocx),
//     después de revisar que cuadre (revisarGeneracion). Re-descargar es el mismo archivo: no se guarda otra vez.
//   · UT CIDET-CDM (Aceite): solo el .zip (las re-descargas sueltas se ignoran); cada acta del .zip va con la forma v1 de
//     99 §244 (guardarUt), con su id fijado UNA vez (el mismo al reintentar).
//   · Antes de escribir se lee del servidor lo ya guardado y se decide (decidirCaptura, con las respuestas del Ingeniero):
//     A ya estaba (no se guarda); C hay una Enviada o Aprobada con esos equipos: ESPERA SU CLIC (11.3); B y D se guarda y
//     se OFRECE anular la anterior (solo una Preparada), con un clic y su confirmación (11.2: «No, que me pregunte»: NADA
//     se anula solo). Ese [Anular «X»] deja además a la nueva con «reemplaza a» = X en el MISMO lote (11.2: «desde ese
//     botón»; repositorio: anularAnterior). El id de lo generado lleva la huella del TEXTO de su Word (huellaTextoWord).
//   · La cola procesa de a una, con 45 s por acta. Si vence: «Todavía no se pudo confirmar (¿sin conexión?)» y
//     [Revisar de nuevo], que primero lee si ya quedó (y si no, reintenta con el MISMO id). Ningún mensaje dice
//     «recargue la página» (se perdería el acta a medio llenar y lo que falta por guardar).
//   · MODO_CAPTURA = 'guardar' (publicación 2b, su «Sí, actívalo», tras probar el simulacro en los 7
//     generadores: 99 §245.8/§245.9). 'simulacro' hace todo MENOS escribir y muestra qué guardaría; «?simulacro=1» en
//     la dirección lo fuerza.
//   · Para comprobar desde fuera: window.__sgmCaptura = {modo, instalada, funciones} y window.__sgmCapturaPendientes(),
//     que cuenta las que siguen guardándose o quedaron sin guardar (app.js lo pregunta antes de cerrar el generador).
// El panel va fijo abajo a la derecha, FUERA de #root, con estilos en línea y solo textContent (nada como HTML), DEBAJO de
// las ventanas de los programas (z-index 900 < 1000 de sus modales: no tapa «Aprobar y generar» ni «Exportar») y con
// «Ocultar» siempre a la vista, que lo deja en un solo botón (1.ª revisión de 99 §245).
// Archivo NUEVO (G-006): de los ya publicados solo importa por nombre lo que ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import {
  GENERADOR_ACTAS, ETIQUETA_ESTADO, ErrorActa, inflarConFlujos, leerHojaXlsx, prepararRegistro, revisarContraRegistro
} from '../../domain/facturacion_actas.js';
import { decidirCaptura, idActaAliado, formatoPesos, textoMes, TEXTOS_ACTAS_ALIADOS } from '../../domain/facturacion_actas_aliados.js';
import {
  PERFILES_CAPTURA, leerResumenAliado, datosDeGeneracion, revisarGeneracion, xmlDelWord, baseSubida, huellaTextoWord
} from '../../domain/facturacion_actas_aliados_lector.js';
import { crearRepositorioAliados } from '../../data/facturacion_actas_aliados.js';
import { crearRepositorioActas, idActaNuevo } from '../../data/facturacion_actas.js';

/** Publicación 2b (99 §245.9, su «Sí, actívalo»): 'guardar'. Volver a 'simulacro' (no escribe nada) es cambiar solo esta línea. */
export const MODO_CAPTURA = 'guardar';
const MODOS_CAPTURA = Object.freeze(['simulacro', 'guardar']);

/** Tiempos (ms): por acta (lectura + escritura), espera del Excel de una generación y de las funciones del programa. */
const TIEMPOS_CAPTURA = Object.freeze({ porActa: 45000, esperaExcel: 3000, esperaFunciones: 1000 });

/** Las funciones que se envuelven: en los aliados, las tres; en Aceite (que entrega un .zip), solo la descarga. */
const FUNCIONES_ALIADO = Object.freeze(['downloadBlob', 'generateDocx', 'generateXLSX']);
const FUNCIONES_UT = Object.freeze(['downloadBlob']);

// ── Textos (sin jerga: el Ingeniero no programa) ───────────────────────────────────────────────────────────────
export const TEXTOS_CAPTURA = Object.freeze({
  lineaGuardar: 'Las actas que genere aquí se guardan solas en SGM (Facturación → Actas por mes).',
  lineaSimulacro: 'SIMULACRO: no se guarda nada en SGM. Aquí abajo se muestra qué se guardaría de cada acta que genere.',
  sinConfirmar: 'Todavía no se pudo confirmar (¿sin conexión?). No cierre el generador.',
  subaloAMano: 'Su archivo sí se descargó. Si no se arregla, súbala en Facturación → Actas por mes.',
  noCuadra: 'Su archivo sí se descargó; avísele a Claude (o súbala en Facturación → Actas por mes).',
  descartada: 'No se guardó (usted lo eligió). Si la necesita, súbala en Facturación → Actas por mes.',
  entendido: 'No se guardó en SGM. Si la necesita, súbala en Facturación → Actas por mes.',
  verUt: 'Véala en Facturación → pestaña «Actas por mes», que vuelve a leer cada vez que la abre.',
  prefijoSimulacro: 'SIMULACRO (no se guardó nada): '
});

/** No se pudo instalar la captura (falta una función del programa, o el generador no guarda aquí). */
export class ErrorCaptura extends Error {
  constructor(mensaje) { super(mensaje); this.name = 'ErrorCaptura'; }
}
/** Se venció el tiempo de espera de un acta (la escritura pudo llegar después: se revisa antes de reintentar). */
class TiempoAgotado extends Error {
  constructor() { super('tiempo agotado'); this.name = 'TiempoAgotado'; }
}

/** El modo de la captura: «?simulacro=1» en la dirección fuerza el simulacro; un modo desconocido también es simulacro. */
export function modoDeCaptura(busqueda = '', modo = MODO_CAPTURA) {
  let forzado = false;
  try { forzado = new URLSearchParams(String(busqueda || '')).get('simulacro') === '1'; } catch (_) { forzado = false; }
  if (forzado) return 'simulacro';
  return MODOS_CAPTURA.includes(modo) ? modo : 'simulacro';
}

// ── Ayudas ──────────────────────────────────────────────────────────────────────────────────────────────────────
const sinPunto = (t) => String(t == null ? '' : t).replace(/[.\s]+$/, '');
const minuscula = (t) => { const s = String(t || ''); return /^\p{Lu}\p{Ll}/u.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; };
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
/** Una copia del payload en ESE momento (structuredClone; si no se puede, por JSON; si tampoco, null). */
function copia(v) {
  try { return structuredClone(v); } catch (_) { /* sigue */ }
  try { return JSON.parse(JSON.stringify(v)); } catch (_) { return null; }
}
async function bytesDe(blob) {
  if (blob instanceof Uint8Array) return blob;
  if (!blob || typeof blob.arrayBuffer !== 'function') throw new ErrorActa('El generador no entregó el archivo.');
  return new Uint8Array(await blob.arrayBuffer());
}
/**
 * El error de guardar, en palabras (los de data/ y de domain/ ya vienen así; aquí se resumen los más comunes). Un error
 * del navegador (en inglés) no se muestra tal cual: queda en la consola (1.ª revisión de 99 §245).
 */
function motivoDe(e) {
  const c = e && e.codigo;
  if (c === 'red') return 'sin conexión con la plataforma';
  if (c === 'sin_permiso') return 'la base no lo aceptó (revise que su perfil de administrador esté activo)';
  if (c === 'cuenta') return 'la sesión venció';
  if (e instanceof ErrorActa || e instanceof ErrorCaptura || typeof c === 'string') return minuscula(sinPunto((e && e.message) || 'error desconocido'));
  try { console.error('[captura]', e); } catch (_) { /* nada */ }
  return 'un error inesperado del navegador (el detalle quedó en su consola)';
}

/**
 * Instala la captura en la página de UN generador (después de montarGenerador). Lanza ErrorCaptura si no se puede (y
 * entonces NO envuelve nada): generador.js avisa «no se guardarán solas» y el generador sigue igual.
 * @param {object} o
 * @param {Window} [o.win]       la ventana del generador (window)
 * @param {{id: string}} o.gen    el generador (domain/facturacion_generadores.js)
 * @param {object} [o.sesion]     la sesión del guardián (para los repositorios)
 * @param {string} [o.modo]       'simulacro' | 'guardar' (por defecto MODO_CAPTURA; «?simulacro=1» lo fuerza)
 * Para las pruebas: o.repos {aliados, ut}, o.vista {pintar(lineas)}, o.inflar, o.tiempos, o.observar (se llama al anotar).
 * @returns {Promise<{modo: string, pendientes: () => number, lineas: () => object[], esperar: () => Promise<void>}>}
 */
export async function instalarCaptura(o = {}) {
  const win = o.win || (typeof window !== 'undefined' ? window : null);
  const gen = o.gen || null;
  const id = gen && gen.id;
  const esUt = id === GENERADOR_ACTAS;
  if (!win || (!esUt && !PERFILES_CAPTURA[id])) throw new ErrorCaptura('Este generador no guarda sus actas en SGM.');
  const tiempos = { ...TIEMPOS_CAPTURA, ...(o.tiempos || {}) };
  const programar = (f, ms) => (typeof win.setTimeout === 'function' ? win.setTimeout(f, ms) : setTimeout(f, ms));
  const pausa = (ms) => new Promise((res) => programar(res, ms));

  // Las funciones del programa (Babel las deja en el nivel superior: son de window). Si faltan, no se envuelve NADA.
  const nombres = esUt ? FUNCIONES_UT : FUNCIONES_ALIADO;
  const faltan = () => nombres.filter((n) => typeof win[n] !== 'function');
  for (let t = 0; faltan().length && t < tiempos.esperaFunciones; t += 100) await pausa(100);
  if (faltan().length) throw new ErrorCaptura('El programa del generador no trae ' + faltan().join(', ') + ': la captura no se instaló.');

  const modo = modoDeCaptura(win.location && win.location.search, o.modo);
  const repos = o.repos || {};
  const porSesion = o.sesion ? { sesion: () => o.sesion } : {};
  const repoAli = repos.aliados || crearRepositorioAliados(porSesion);
  const repoUt = repos.ut || crearRepositorioActas(porSesion);
  const inflar = o.inflar || inflarConFlujos;
  const observar = typeof o.observar === 'function' ? o.observar : null;
  const vista = o.vista || crearVista(win.document, () => modo);

  // ── Estado ──
  const lineas = [];
  let numero = 0;
  let buscando = 0;                 // descargas cuya generación todavía se está buscando (cuentan como pendientes)
  const porBlob = new WeakMap();    // archivo (Blob) → su generación
  const zipsVistos = new WeakSet(); // los .zip de Aceite ya procesados
  const generaciones = [];          // las últimas, en orden
  let actual = null;                // la generación en curso (generateDocx abre una; generateXLSX la completa)

  const PEND_GUARDAR = new Set(['cola', 'trabajando', 'sinConfirmar', 'espera', 'error', 'bloqueada']);
  // En simulacro no se guarda nada: nada queda pendiente (cerrar el generador no debe decir «se está guardando»).
  const pendientes = () => (modo === 'guardar' ? buscando + lineas.filter((l) => PEND_GUARDAR.has(l.estado)).length : 0);

  const pintar = () => { try { vista.pintar(lineas.slice()); } catch (e) { console.error('[captura] no se pudo pintar el panel:', e); } };
  let cambios = 0;                  // para anunciar (aria-live) solo la última línea que cambió
  function nuevaLinea(nombre) {
    const l = { n: ++numero, nombre: String(nombre || ''), estado: 'cola', texto: 'En espera: «' + nombre + '»…', nota: '', avisos: [], acciones: [], trabajo: null, cambio: ++cambios };
    lineas.push(l);
    // Se conservan las 40 últimas (las que siguen pendientes nunca se quitan).
    while (lineas.length > 40) {
      const i = lineas.findIndex((x) => !PEND_GUARDAR.has(x.estado));
      if (i < 0) break;
      lineas.splice(i, 1);
    }
    pintar();
    return l;
  }
  function poner(l, estado, texto, { nota = '', acciones = [] } = {}) {
    l.estado = estado; l.texto = texto; l.nota = nota; l.acciones = acciones; l.cambio = ++cambios;
    pintar();
  }
  /** [Entendido]: la que no se guardó deja de contar como pendiente (no pregunta en cada cierre). */
  const entendido = (l) => ({ etiqueta: 'Entendido (la subo a mano)', hacer: () => poner(l, 'descartada', '«' + l.nombre + '»: ' + TEXTOS_CAPTURA.entendido) });
  const trabajando = (l, texto) => poner(l, 'trabajando', texto || (modo === 'simulacro' ? 'Revisando «' + l.nombre + '» (simulacro)…' : 'Guardando en SGM «' + l.nombre + '»…'));

  let cola = Promise.resolve();
  function encolar(fn) {
    const p = cola.then(fn).catch((e) => { console.error('[captura] error inesperado:', e); });
    cola = p;
    return p;
  }
  /** Una acción del panel: la línea vuelve a la cola y su trabajo corre en orden. */
  const accion = (l, etiqueta, fn) => ({ etiqueta, hacer: () => { poner(l, 'cola', 'En espera: «' + l.nombre + '»…'); return encolar(fn); } });

  function conTiempo(p, ms) {
    let t;
    const limite = new Promise((_, rej) => { t = programar(() => rej(new TiempoAgotado()), ms); });
    return Promise.race([Promise.resolve(p).finally(() => clearTimeout(t)), limite]);
  }

  // ── Resultados comunes ──
  function bloquear(l, motivo) {
    poner(l, 'bloqueada', 'No se guardó en SGM «' + l.nombre + '»: ' + minuscula(sinPunto(motivo)) + '.', { nota: TEXTOS_CAPTURA.noCuadra, acciones: modo === 'guardar' ? [entendido(l)] : [] });
  }
  function fallo(l, e, reintentar) {
    if (e instanceof TiempoAgotado && l.trabajo && l.trabajo.intento) {
      return poner(l, 'sinConfirmar', '«' + l.nombre + '»: ' + TEXTOS_CAPTURA.sinConfirmar, { acciones: [accion(l, 'Revisar de nuevo', reintentar)] });
    }
    const motivo = e instanceof TiempoAgotado ? 'no hubo respuesta de la plataforma (¿sin conexión?)' : motivoDe(e);
    return poner(l, 'error', 'No se guardó en SGM «' + l.nombre + '»: ' + motivo + '.', { nota: TEXTOS_CAPTURA.subaloAMano, acciones: [accion(l, 'Reintentar', reintentar), entendido(l)] });
  }
  /** «· <Mes> · Preparada · $ n» del acta que se guarda. */
  const resumenGuardado = (r) => [textoMes(r.periodo), ETIQUETA_ESTADO.preparada, formatoPesos(r.totalCentavos)].filter(Boolean).join(' · ');
  function ofertasDeAnular(l, dec, anular) {
    if (!dec || !dec.ofrecerAnular || !dec.ofrecerAnular.length) return [];
    return dec.ofrecerAnular.filter((x) => !(l.anuladas || []).includes(x.id)).map((x) => ({ etiqueta: 'Anular «' + x.nombre + '»', hacer: () => pedirAnular(l, dec, anular, x) }));
  }
  function guardada(l, dec, anular) {
    const t = l.trabajo;
    const texto = 'Guardada en SGM «' + l.nombre + '» · ' + resumenGuardado(t.resumen) + '.';
    const ofertas = ofertasDeAnular(l, dec, anular);
    // El aviso de «posible duplicado» también sin nada que ofrecer (caso D con una Enviada o Aprobada sin lista).
    const aviso = dec && (ofertas.length || (dec.caso === 'D' && dec.posibleDuplicado)) ? dec.mensaje : '';
    poner(l, 'guardada', texto, { nota: [t.ut ? TEXTOS_CAPTURA.verUt : '', aviso].filter(Boolean).join(' '), acciones: ofertas });
  }
  /** [Anular «X»] → confirmación (2 pasos) → la anterior pasa a Anulada. Nada se anula solo (11.2). */
  function pedirAnular(l, dec, anular, x) {
    const volver = () => guardada(l, dec, anular);
    let pulsado = false;   // un segundo clic (o Enter repetido) antes de repintar no la anula dos veces
    poner(l, 'guardada', l.texto, {
      nota: '¿Anular «' + x.nombre + '»? Deja de contar en lo facturado o preparado de su mes. Nada se borra: el estado se puede volver a cambiar en Facturación → Actas por mes.',
      acciones: [
        // Sin botones mientras espera su turno en la cola: un segundo clic no la anula dos veces (1.ª revisión de 99 §245).
        { etiqueta: 'Sí, anular «' + x.nombre + '»', hacer: () => { if (pulsado) return undefined; pulsado = true; poner(l, 'guardada', l.texto, { nota: 'Anulando «' + x.nombre + '»…' }); return encolar(async () => {
          try {
            await conTiempo(anular(x), tiempos.porActa);
            l.anuladas = [...(l.anuladas || []), x.id];
            const resto = ofertasDeAnular(l, dec, anular);
            const otras = dec.ofrecerAnular.filter((y) => !l.anuladas.includes(y.id)).map((y) => '«' + y.nombre + '»').join(', ');
            poner(l, 'guardada', l.texto, { nota: '«' + x.nombre + '» quedó Anulada.' + (resto.length ? ' También se cruza con ' + otras + ': revísela.' : ''), acciones: resto });
          } catch (e) {
            poner(l, 'guardada', l.texto, { nota: 'No se pudo anular «' + x.nombre + '»: ' + (e instanceof TiempoAgotado ? 'no hubo respuesta (¿sin conexión?); revise en Facturación → Actas por mes' : motivoDe(e)) + '.', acciones: ofertasDeAnular(l, dec, anular) });
          }
        }); } },
        { etiqueta: 'No', hacer: volver }
      ]
    });
  }

  /**
   * Lo común después de decidir (A–E): qué se muestra, si espera su clic o si se guarda. `op`: {forzar, guardar(),
   * anular(x), reintentar(), forzado()}.
   */
  async function seguir(l, dec, op) {
    const t = l.trabajo;
    if (dec.caso === 'A') {
      if (t.intento) return guardada(l, null, op.anular);       // lo que se intentó guardar antes sí llegó
      return poner(l, 'ya', (modo === 'simulacro' ? 'SIMULACRO: ' : '') + '«' + l.nombre + '»: ' + dec.mensaje);
    }
    if (dec.caso === 'C' && !op.forzar) {
      if (modo === 'simulacro') {
        return poner(l, 'simulacro', TEXTOS_CAPTURA.prefijoSimulacro + 'no guardaría «' + l.nombre + '» sin su clic. '
          + dec.mensaje.replace(TEXTOS_ACTAS_ALIADOS.esperaClic, '').trim() + ' Le preguntaría si la guarda igual como Preparada.');
      }
      return poner(l, 'espera', '«' + l.nombre + '»: ' + dec.mensaje, {
        acciones: [
          accion(l, 'Guardarla como Preparada', op.forzado),
          { etiqueta: 'No guardar', hacer: () => poner(l, 'descartada', '«' + l.nombre + '»: ' + TEXTOS_CAPTURA.descartada) }
        ]
      });
    }
    if (modo === 'simulacro') {
      const n = t.resumen.equipos;
      const ofrece = dec.ofrecerAnular && dec.ofrecerAnular.length
        ? 'Después le ofrecería anular ' + dec.ofrecerAnular.map((x) => '«' + x.nombre + '»').join(', ') + (dec.caso === 'B' ? ' (tiene los mismos equipos).' : ' (posible duplicado).')
        : (dec.posibleDuplicado ? 'La marcaría como posible duplicado: ' + dec.mensaje : '');
      return poner(l, 'simulacro', TEXTOS_CAPTURA.prefijoSimulacro + 'se guardaría «' + l.nombre + '» · ' + resumenGuardado(t.resumen) + ' · ' + plural(n, 'equipo', 'equipos') + '.', { nota: ofrece });
    }
    const yaIntentada = t.intento;
    t.intento = true;
    const p = Promise.resolve().then(op.guardar);
    // Si la escritura llega después de vencido el tiempo, la línea pasa sola a «Guardada» (también si entretanto un
    // reintento sin conexión la dejó en «No se guardó», o si él pulsó «Entendido»: 1.ª revisión de 99 §245).
    p.then(() => { if (['sinConfirmar', 'error', 'descartada'].includes(l.estado)) guardada(l, dec, op.anular); }, () => {});
    try {
      await conTiempo(p, t.resta());
    } catch (e) {
      // «Ya estaba»: si antes se intentó guardar ESTA misma acta (tiempo vencido), lo que llegó es lo nuestro.
      if (e && e.codigo === 'repetida') return yaIntentada ? guardada(l, dec, op.anular) : poner(l, 'ya', '«' + l.nombre + '»: ' + TEXTOS_ACTAS_ALIADOS.yaGuardada + '.');
      return fallo(l, e, op.reintentar);
    }
    return guardada(l, dec, op.anular);
  }

  // ── Aliados ──
  function buscarGeneracion(blob) {
    if (!blob || typeof blob !== 'object') return null;
    return porBlob.get(blob) || generaciones.find((g) => (g.docx && g.docx.blob === blob) || g.xlsx === blob) || null;
  }
  async function esperarExcel(g) {
    for (let t = 0; !g.xlsx && t < tiempos.esperaExcel; t += 100) await pausa(100);
    return g.xlsx || null;
  }
  async function tareaAliado(g, nombreDescarga, l) {
    trabajando(l);
    try {
      let docx = g.docx;
      if (!docx) { try { docx = await conTiempo(g.docxPromesa, tiempos.esperaExcel); } catch (_) { docx = null; } }
      const xlsxBlob = await esperarExcel(g);
      if (!docx || !docx.blob) return bloquear(l, 'el generador no devolvió el Word del acta');
      if (!xlsxBlob) return bloquear(l, 'el generador no armó el Excel del acta');
      const [bDocx, bXlsx] = await Promise.all([bytesDe(docx.blob), bytesDe(xlsxBlob)]);
      let resumen;
      try {
        resumen = leerResumenAliado((await leerHojaXlsx(bXlsx, { inflar })).celdas);
      } catch (e) {
        if (!(e instanceof ErrorActa)) throw e;
        resumen = { etiquetas: {}, equipos: [], errores: [e.message], avisos: [] };
      }
      const r = datosDeGeneracion({ generador: id, payload: g.payload, docx, resumen, nombre: nombreDescarga });
      if (!r.datos) return bloquear(l, r.bloqueos[0] || 'no cuadra');
      let textoWord = null;
      try { textoWord = await xmlDelWord(bDocx, { inflar }); } catch (_) { textoWord = null; }
      const rev = revisarGeneracion({ generador: id, datos: r.datos, docx, resumen, nombre: nombreDescarga, bytes: { docx: bDocx.length, xlsx: bXlsx.length }, textoWord });
      if (rev.bloqueos.length) return bloquear(l, rev.bloqueos[0]);
      l.avisos = [...r.avisos, ...rev.avisos];
      // El sufijo del id: la huella del TEXTO del Word (volver a Generar sin cambios = el mismo id; con otra fecha, otro
      // alcance u otro firmante = otro id, y se ofrece anular la anterior; 1.ª revisión de 99 §245).
      let sufijo = '';
      try { sufijo = textoWord ? await huellaTextoWord(textoWord) : ''; } catch (_) { sufijo = ''; }
      l.trabajo = {
        tipo: 'aliado', id: await idActaAliado(r.datos, sufijo), datos: r.datos, archivos: { docx: bDocx, xlsx: bXlsx },
        resumen: { periodo: r.datos.periodo, totalCentavos: r.datos.totalCentavos, equipos: r.datos.equipos.length }, intento: false, resta: () => tiempos.porActa
      };
    } catch (e) {
      return bloquear(l, 'no se pudo leer lo que armó el generador (' + motivoDe(e) + ')');
    }
    return revisarYGuardarAliado(l, false);
  }
  async function revisarYGuardarAliado(l, forzar) {
    const t = l.trabajo;
    trabajando(l);
    const fin = Date.now() + tiempos.porActa;
    t.resta = () => Math.max(1, fin - Date.now());
    const reintentar = () => revisarYGuardarAliado(l, forzar);
    let existente; let registradas;
    try {
      [existente, registradas] = await conTiempo(Promise.all([
        Promise.resolve().then(() => repoAli.porId(t.id)),
        Promise.resolve().then(() => repoAli.cruzables({ generador: t.datos.generador, periodo: t.datos.periodo }))
      ]), t.resta());
    } catch (e) {
      return fallo(l, e, reintentar);
    }
    const dec = decidirCaptura({ id: t.id, datos: t.datos, existente, registradas: registradas || [] });
    return seguir(l, dec, {
      forzar,
      guardar: () => repoAli.guardar({ id: t.id, datos: t.datos, archivos: t.archivos, estado: 'preparada', origen: 'generar', anular: null }),
      // [Anular «X»]: X pasa a Anulada y la nueva queda con «reemplaza a» = X, en UN lote (respuesta 11.2).
      anular: (x) => repoAli.anularAnterior({ nueva: { id: t.id, generador: t.datos.generador }, anterior: { ...x, coleccion: 'aliados' } }),
      reintentar,
      forzado: () => revisarYGuardarAliado(l, true)
    });
  }

  // ── UT CIDET-CDM (Aceite): el .zip, acta por acta ──
  async function leerRegistradasUt(ctx, ms) {
    if (!ctx.registradas) {
      const r = await conTiempo(Promise.resolve().then(() => repoUt.listar()), ms);
      ctx.registradas = (r && Array.isArray(r.actas) ? r.actas : []).filter((a) => a && a.generador === GENERADOR_ACTAS);
    }
    return ctx.registradas;
  }
  async function tareaZip(blob, nombreZip, lz) {
    trabajando(lz, 'Revisando las actas del .zip «' + nombreZip + '»' + (modo === 'simulacro' ? ' (simulacro)' : '') + '…');
    let r;
    try {
      r = await prepararRegistro([{ nombre: nombreZip, bytes: await bytesDe(blob) }], { inflar });
    } catch (e) {
      return bloquear(lz, 'no se pudo leer el .zip (' + motivoDe(e) + ')');
    }
    if (!r.actas.length) return bloquear(lz, 'el .zip no trae actas');
    poner(lz, 'info', '«' + nombreZip + '»: ' + plural(r.actas.length, 'acta', 'actas') + '. Cada una va en su propia línea.');
    const ctx = { registradas: null };
    const propias = r.actas.map((p) => {
      const l = nuevaLinea(p.nombre);
      // El id se fija UNA vez por acta: el mismo al reintentar (la regla solo deja crear: no se repite).
      l.trabajo = { tipo: 'ut', ut: true, id: idActaNuevo(), previa: p, ctx, intento: false, resta: () => tiempos.porActa, resumen: null };
      return l;
    });
    for (const l of propias) await revisarYGuardarUt(l, false);
    return undefined;
  }
  async function revisarYGuardarUt(l, forzar) {
    const t = l.trabajo;
    trabajando(l);
    const fin = Date.now() + tiempos.porActa;
    t.resta = () => Math.max(1, fin - Date.now());
    const reintentar = () => { t.ctx.registradas = null; return revisarYGuardarUt(l, forzar); };
    let registradas;
    try {
      if (t.intento && await conTiempo(Promise.resolve().then(() => repoAli.existeUt(t.id)), t.resta())) {
        return guardada(l, null, null);
      }
      registradas = await leerRegistradasUt(t.ctx, t.resta());
    } catch (e) {
      return fallo(l, e, reintentar);
    }
    const [p] = revisarContraRegistro([t.previa], registradas);
    const d = p.datos;
    t.resumen = { periodo: d ? d.periodo : '', totalCentavos: d && Number.isFinite(d.total) ? Math.round(d.total * 100) : null, equipos: d ? d.equipos.length : 0 };
    const ya = registradas.find((x) => x.huellaXlsx && x.huellaXlsx === p.huellaXlsx);
    const anular = (x) => repoUt.cambiarEstado(x, 'anulada');
    if (ya) return seguir(l, decidirCaptura({ existente: ya, ut: true }), { anular });
    if (p.bloqueos.length || !d) return bloquear(l, p.bloqueos[0] || 'no se pudo leer el acta');
    const dec = decidirCaptura({ id: t.id, datos: { ...d, generador: GENERADOR_ACTAS }, registradas, ut: true });
    return seguir(l, dec, {
      forzar,
      guardar: () => repoAli.guardarUt({ id: t.id, previa: p, estado: 'preparada', anular: null }),
      anular,
      reintentar,
      forzado: () => { t.ctx.registradas = null; return revisarYGuardarUt(l, true); }
    });
  }

  // ── Lo que llega de cada descarga (después de que el original ya descargó) ──
  function recibirDescarga(blob, nombre) {
    const nom = String(nombre == null ? '' : nombre);
    if (esUt) {
      if (!/\.zip$/i.test(nom) || !blob || typeof blob !== 'object' || zipsVistos.has(blob)) return;   // los sueltos y las re-descargas no
      zipsVistos.add(blob);
      const lz = nuevaLinea(nom);
      encolar(() => tareaZip(blob, nom, lz));
      return;
    }
    const empezar = (g) => {
      if (!g || g.procesada) return null;          // no es de una generación, o ya se procesó (re-descarga)
      g.procesada = true;
      return nuevaLinea(baseSubida(nom));
    };
    const g = buscarGeneracion(blob);
    if (g) {
      const l = empezar(g);
      if (l) encolar(() => tareaAliado(g, nom, l));
      return;
    }
    // Todavía no se sabe de qué generación es (su Word pudo no haber terminado): se espera un poco. Mientras tanto
    // cuenta como pendiente.
    buscando++;
    encolar(async () => {
      let g2 = null; let l = null;
      try {
        const abiertas = generaciones.filter((x) => !x.docx && !x.falloDocx).map((x) => x.docxPromesa);
        if (abiertas.length) { try { await conTiempo(Promise.allSettled(abiertas), tiempos.esperaExcel); } catch (_) { /* sigue */ } }
        g2 = buscarGeneracion(blob);
        l = empezar(g2);
      } finally {
        buscando--;
        pintar();
      }
      if (l) await tareaAliado(g2, nom, l);
    });
  }

  // ── Los envoltorios: el original PRIMERO, su valor INTACTO; lo de SGM en try/catch ──
  const anotar = (que, fn) => {
    try { if (observar) observar(que); fn(); } catch (e) { try { console.error('[captura] no se pudo anotar (' + que + '):', e); } catch (_) { /* nada */ } }
  };
  const orig = {};
  for (const n of nombres) orig[n] = win[n];
  win.downloadBlob = function downloadBlobSgm(...args) {
    const r = orig.downloadBlob.apply(this, args);
    anotar('descarga', () => { programar(() => { try { recibirDescarga(args[0], args[1]); } catch (e) { console.error('[captura]', e); } }, 0); });
    return r;
  };
  if (!esUt) {
    win.generateDocx = function generateDocxSgm(...args) {
      const r = orig.generateDocx.apply(this, args);
      anotar('docx', () => {
        const g = { payload: copia(args[0]), docxPromesa: r, docx: null, falloDocx: false, xlsx: null, procesada: false };
        generaciones.push(g);
        if (generaciones.length > 20) generaciones.shift();
        actual = g;
        Promise.resolve(r).then((v) => {
          try { g.docx = v || null; if (v && v.blob && typeof v.blob === 'object') porBlob.set(v.blob, g); } catch (_) { /* nada */ }
        }, () => { g.falloDocx = true; });
      });
      return r;
    };
    win.generateXLSX = function generateXLSXSgm(...args) {
      const b = orig.generateXLSX.apply(this, args);
      anotar('xlsx', () => {
        const g = actual;
        if (g && !g.xlsx) { g.xlsx = b; if (b && typeof b === 'object') porBlob.set(b, g); }
      });
      return b;
    };
  }

  // ── Para comprobar desde fuera y para no perder nada al cerrar ──
  win.__sgmCaptura = Object.freeze({ modo, instalada: true, funciones: nombres.length, generador: id });
  win.__sgmCapturaPendientes = () => pendientes();
  if (typeof win.addEventListener === 'function') {
    win.addEventListener('beforeunload', (ev) => {
      if (modo === 'guardar' && pendientes() > 0) { ev.preventDefault(); ev.returnValue = ''; }
    });
  }
  pintar();

  return {
    modo,
    pendientes,
    /** Una foto de las líneas del panel (para las pruebas). */
    lineas: () => lineas.map((l) => ({ nombre: l.nombre, estado: l.estado, texto: l.texto, nota: l.nota, avisos: l.avisos.slice(), acciones: l.acciones.slice(), id: l.trabajo ? l.trabajo.id : '' })),
    /** Espera a que la cola quede quieta. */
    async esperar() { let c; do { c = cola; await c; } while (c !== cola); }
  };
}

// ── El panel (fijo abajo a la derecha, fuera de #root; estilos en línea; solo textContent) ──────────────────────────
// z-index 900: DEBAJO de las ventanas de los programas (sus modales usan 1000–1200), para no tapar «Aprobar y generar» ni
// «Exportar Word y Excel» (1.ª revisión de 99 §245, medido con elementFromPoint en 1100×720 y 1400×760).
const ESTILO_CAJA = 'position:fixed;right:12px;bottom:12px;z-index:900;width:min(420px,calc(100vw - 24px));max-height:45vh;overflow:auto;'
  + 'box-sizing:border-box;margin:0;padding:8px 10px;border-radius:10px;background:#ffffff;color:#1d2433;border:1px solid #c9d3e6;'
  + 'box-shadow:0 6px 24px rgba(16,24,40,.18);font:500 13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:left';
/** Plegado: solo el botón «Ver», sin caja (no tapa nada más). */
const ESTILO_CAJA_PLEGADA = 'position:fixed;right:12px;bottom:12px;z-index:900;margin:0;padding:0;background:transparent;border:0;'
  + 'font:500 13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif';
const ESTILO_FIJA = 'margin:0;font-weight:600;color:#0b3d91';
const ESTILO_FIJA_SIMULACRO = 'margin:0;font-weight:700;color:#7a4200';
const ESTILO_OCULTO = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0';
const COLOR_ESTADO = {
  guardada: '#1e7b34', ya: '#1e7b34', simulacro: '#7a4200', info: '#5b6476', descartada: '#5b6476',
  cola: '#0b3d91', trabajando: '#0b3d91', espera: '#7a4200', sinConfirmar: '#7a4200', error: '#b3140e', bloqueada: '#b3140e'
};
const ESTILO_BOTON = 'margin:4px 6px 0 0;padding:4px 10px;min-height:32px;border-radius:6px;border:1px solid #0b3d91;background:#ffffff;color:#0b3d91;'
  + 'font:600 12px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer';

function crearVista(doc, modoActual) {
  if (!doc || !doc.body) return { pintar() {} };
  const caja = doc.createElement('section');
  caja.id = 'sgmCaptura';
  caja.setAttribute('aria-label', 'Actas que se guardan en SGM');
  caja.setAttribute('style', ESTILO_CAJA);
  // «Ocultar» SIEMPRE a la vista: pliega TODO el panel (la línea fija incluida) y deja solo «Ver».
  const plegar = doc.createElement('button');
  plegar.type = 'button';
  const ESTILO_PLEGAR = ESTILO_BOTON + ';margin:0 0 0 8px;float:right';
  plegar.setAttribute('style', ESTILO_PLEGAR);
  plegar.setAttribute('aria-controls', 'sgmCapturaCuerpo');
  plegar.setAttribute('aria-expanded', 'true');
  plegar.textContent = 'Ocultar';
  const cuerpo = doc.createElement('div');
  cuerpo.id = 'sgmCapturaCuerpo';
  const fija = doc.createElement('p');
  const lista = doc.createElement('div');
  cuerpo.append(fija, lista);
  // Lo que se anuncia al lector de pantalla: SOLO la última línea que cambió (no todas en cada cambio).
  const vivo = doc.createElement('p');
  vivo.setAttribute('role', 'status');
  vivo.setAttribute('aria-live', 'polite');
  vivo.setAttribute('style', ESTILO_OCULTO);
  caja.append(plegar, cuerpo, vivo);
  doc.body.appendChild(caja);
  let plegada = false;
  let anunciada = '';
  plegar.addEventListener('click', () => {
    plegada = !plegada;
    cuerpo.hidden = plegada;
    caja.setAttribute('style', plegada ? ESTILO_CAJA_PLEGADA : ESTILO_CAJA);
    plegar.setAttribute('style', plegada ? ESTILO_BOTON + ';margin:0;white-space:nowrap;box-shadow:0 2px 10px rgba(16,24,40,.18)' : ESTILO_PLEGAR);
    plegar.textContent = plegada ? 'Ver las actas de SGM' : 'Ocultar';
    plegar.setAttribute('aria-expanded', plegada ? 'false' : 'true');
  });
  return {
    pintar(lineas) {
      const simulacro = modoActual() === 'simulacro';
      fija.textContent = simulacro ? TEXTOS_CAPTURA.lineaSimulacro : TEXTOS_CAPTURA.lineaGuardar;
      fija.setAttribute('style', simulacro ? ESTILO_FIJA_SIMULACRO : ESTILO_FIJA);
      // El foco: si estaba en un botón de una línea, vuelve a ese botón (o al primero de esa línea; si no, a «Ocultar»).
      const activo = doc.activeElement;
      const tenia = activo && lista.contains && lista.contains(activo) ? { linea: activo.getAttribute && activo.getAttribute('data-linea'), etiqueta: activo.textContent } : null;
      lista.textContent = '';
      // La más reciente arriba (cerca de la línea fija).
      for (const l of lineas.slice().reverse()) {
        const div = doc.createElement('div');
        div.setAttribute('style', 'margin:8px 0 0;padding:6px 8px;border-left:4px solid ' + (COLOR_ESTADO[l.estado] || '#5b6476') + ';background:#f6f8fc;border-radius:4px');
        const p = doc.createElement('p');
        p.setAttribute('style', 'margin:0;color:' + (COLOR_ESTADO[l.estado] || '#1d2433'));
        p.textContent = l.texto;
        div.appendChild(p);
        for (const t of [l.nota, ...(l.avisos || []).map((a) => 'Aviso: ' + a)]) {
          if (!t) continue;
          const q = doc.createElement('p');
          q.setAttribute('style', 'margin:4px 0 0;color:#3b4456');
          q.textContent = t;
          div.appendChild(q);
        }
        for (const a of l.acciones || []) {
          const b = doc.createElement('button');
          b.type = 'button';
          b.setAttribute('style', ESTILO_BOTON);
          b.setAttribute('data-linea', String(l.n));
          b.textContent = a.etiqueta;
          b.addEventListener('click', () => { try { a.hacer(); } catch (e) { console.error('[captura]', e); } });
          div.appendChild(b);
        }
        lista.appendChild(div);
      }
      if (tenia) {
        const botones = [...lista.querySelectorAll('button')].filter((b) => b.getAttribute('data-linea') === tenia.linea);
        const destino = botones.find((b) => b.textContent === tenia.etiqueta) || botones[0] || plegar;
        try { destino.focus(); } catch (_) { /* nada */ }
      }
      const ultima = lineas.reduce((m, l) => (!m || (l.cambio || 0) > (m.cambio || 0) ? l : m), null);
      const clave = ultima ? ultima.n + '|' + ultima.cambio : '';
      if (ultima && clave !== anunciada) { anunciada = clave; vivo.textContent = ultima.texto; }
    }
  };
}
