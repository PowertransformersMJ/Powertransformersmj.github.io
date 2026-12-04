// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · pendientes de la UT CIDET-CDM con el INVENTARIO y las ACTAS, sin ODT (99 §244.10)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §244.10): es el muestreo nuevo, el de las actas que adjuntó («te dije que es un muestreo …
// a partir de las actas que te adjunté»), y «no mezcles el modulo de ODT con la facturacion»; a la propuesta, «Sí,
// rehazlo así». (El texto completo de su frase está en 99 §244.10: aquí se acorta porque la revisión de literales del
// módulo lo toma por un trozo de un acta.) Antes (99 §244) los pendientes
// salían del último corte de ODT de Indicadores y contaban como facturada toda ODT en un acta vigente, preparadas
// incluidas. Ahora se calculan SOLO con datos de Facturación (se calcula en vivo; no se guarda, L-138):
//   · el inventario del generador de Aceite (facturacion_generadores/aceite-cidet-cdm: `ots` = trafos y `tpts` = TPT, y
//     su catálogo);
//   · las actas registradas en facturacion_actas. Las anuladas no cuentan: anular un acta devuelve sus equipos al estado
//     que les dan las demás.
// No lee cortes de ODT, ni el informe de Afinia, ni fechas o números de ODT, y no importa NINGÚN archivo que los lea: las
// zonas, las etiquetas y el catálogo salen de domain/facturacion_zonas_ut.js (una prueba estática recorre los imports).
// Reglas (decisión de 99 §244.10):
//   · UNIVERSO: cada equipo del inventario cuya zona (la del inventario) es una de ZONAS_UT. El TPT toma la zona, el
//     departamento, la subestación y la OT de su trafo (se busca por su código: solo letras y cifras). Cada matrícula
//     cuenta UNA vez (por su código; si el inventario la repite, vale la primera y se avisa). Los equipos sin zona, de
//     una zona donde la UT no factura o los TPT cuyo trafo no está entre los trafos del inventario no entran: se
//     cuentan, sin listarlos.
//   · Cada equipo del universo se empareja por su código con los equipos de las actas vigentes. Manda el estado de cada
//     acta:
//       - FACTURADO: está en al menos un acta CIDET y en al menos un acta CDM, las dos enviadas o aprobadas;
//       - A MEDIAS: está en un acta enviada o aprobada de un solo tipo y no en una del otro. Se dice cuál falta y si el
//         otro tipo está en un acta preparada (con el valor real de ESA parte, la del tipo que falta);
//       - EN ACTA PREPARADA: ni facturado ni a medias, pero está en un acta sin enviar (preparada). Se dice en cuál o
//         cuáles, con el VALOR REAL del equipo en ellas (la suma de sus ítems, cantidad × precio: subtotalEquipo, la
//         regla con que el acta calcula su total);
//       - SIN ACTA: no está en ningún acta vigente. Lleva el VALOR ESTIMADO con el catálogo (por equipo, los ítems 1, 2 y
//         13 y dos veces el 9 y el 10; el 11, el transporte, una vez por subestación y departamento del bloque, en la
//         PRIMERA fila de esa subestación). Si en esa subestación el transporte ya está en un acta vigente, la fila lo
//         dice (el estimado no cambia: es la regla; si va en la misma visita, baja ese transporte);
//       - EN ACTAS, FUERA DEL INVENTARIO DE LA UT: cada equipo de un acta vigente que no está en el universo (matrícula
//         que el inventario no tiene, equipo sin zona o de una zona sin UT, o TPT sin su trafo), con sus actas, su
//         estado y el motivo, para revisarlo.
//   · «Sin acta» y «En acta preparada» van en BLOQUES por zona y departamento (orden del esquema de SGM), cada fila con
//     su subestación, matrícula, tipo (trafo o TPT) y valor. El TPT va en su propia fila.
//   · Las notas dicen la verdad en los bordes: «vigente» (las anuladas no cuentan, y si el equipo está en una anulada se
//     dice); un equipo en MÁS DE UN acta del mismo tipo (se cobraría dos veces) lo dice su nota y el resumen lo cuenta.
// El resultado lleva una MARCA (MARCA_PENDIENTES_INVENTARIO): el Excel nuevo la comprueba y, si no está, no arma nada
// (caché de 10 minutos: nunca un libro equivocado en silencio).
// Puro: sin DOM ni Firebase (se prueba en Node con datos INVENTADOS). En el repo PÚBLICO no se escribe ningún lugar ni
// dato real: zonas y departamentos salen del esquema de SGM; matrículas, valores y nombres, de los datos.
// Archivo NUEVO a propósito (L-102 / G-006): a sus vecinos ya publicados solo les pide nombres que ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import { codigo, TIPOS, ETIQUETA_ESTADO, subtotalEquipo, formatoCOP } from './facturacion_actas.js';
import { ZONAS_UT, esZonaUt, etiquetaZona, ITEMS_ESTIMADO, preciosDe, valorPorEquipo, textoZonasUt } from './facturacion_zonas_ut.js';

/** La marca del cálculo: el Excel nuevo solo arma el libro con un cálculo que la trae (99 §244.10). */
export const MARCA_PENDIENTES_INVENTARIO = 'pendientes-inventario-1';
/** Los estados de un acta que cuentan como FACTURADA (las demás vigentes están sin enviar). */
export const ESTADOS_FACTURADO = Object.freeze(['enviada', 'aprobada']);
/** Los grupos de cada equipo (en la pantalla y en la columna «Grupo» del Excel). */
export const GRUPOS_INVENTARIO = Object.freeze({
  facturado: 'Facturado',
  aMedias: 'A medias',
  preparada: 'En acta preparada',
  sinActa: 'Sin acta',
  fuera: 'En actas fuera del inventario'
});
export const ETIQUETA_TIPO_EQUIPO = Object.freeze({ trafo: 'Trafo', tpt: 'TPT' });
/** Las notas de los valores (las mismas en la pantalla y en el Excel). */
export const NOTA_VALORES = 'El valor de «En acta preparada» es el REAL: la suma de los ítems de cada equipo en su acta. El de «Sin acta» es ESTIMADO con el catálogo del contrato: por equipo, los ítems 1 y 2 (laboratorio), el 13 y dos veces el 9 y el 10 (por muestra), y el 11 (transporte) una vez por subestación y departamento.';
export const NOTA_SIN_CATALOGO_INVENTARIO = 'El catálogo del generador no trae todos los ítems del valor estimado (1, 2, 9, 10, 11 y 13): no se muestra el valor de «Sin acta». El de «En acta preparada» es el real.';
/** Cuando el inventario no tiene ningún equipo en las zonas de la UT: no se sabe qué falta (nunca un «sin pendientes»). */
export const NOTA_UNIVERSO_VACIO = 'El inventario del generador de Aceite no tiene ningún equipo en ' + textoZonasUt()
  + ': revise la columna de zona del archivo original y vuelva a cargarlo en la pestaña «Generadores». Mientras tanto no se sabe qué falta por facturar.';

const texto = (v) => (v == null ? '' : String(v).trim());
const textoOt = (v) => (v == null ? '' : typeof v === 'number' && Number.isFinite(v) ? String(Math.trunc(v)) : texto(v));
const unicos = (xs) => [...new Set(xs)];
const esFacturada = (estado) => ESTADOS_FACTURADO.includes(estado);
const totalDe = (a) => (Number.isFinite(a && a.total) ? a.total : 0);
/** «el acta X» / «las actas X · Y». */
const lasActas = (nombres) => (nombres.length === 1 ? 'el acta ' : 'las actas ') + nombres.join(' · ');
const nombresDe = (xs) => unicos(xs.map((x) => x.nombre));
/** Cuántas actas DISTINTAS (por su id; sin id, por su nombre). */
const actasDistintas = (xs) => unicos(xs.map((x) => x.id || x.nombre)).length;
/** El transporte (ítem 11) en los ítems de un equipo del acta. */
const llevaTransporte = (e) => Array.isArray(e && e.items) && e.items.some((i) => Number(i && i.id) === ITEMS_ESTIMADO.transporte && Number(i.cantidad) > 0);
const juntar = (...partes) => partes.filter(Boolean).join(' ');

/**
 * Lo FACTURADO (actas enviadas o aprobadas) y lo PREPARADO sin enviar de unas actas; las anuladas no suman. La pantalla
 * (cabecera de cada mes) y el Excel («Resumen») usan esta misma cuenta.
 * @returns {{facturado:number, preparado:number, actasFacturadas:number, actasSinEnviar:number, anuladas:number}}
 */
export function sumasPorEstado(actas) {
  const lista = (actas || []).filter(Boolean);
  const vigentes = lista.filter((a) => a.estado !== 'anulada');
  const fact = vigentes.filter((a) => esFacturada(a.estado));
  const prep = vigentes.filter((a) => !esFacturada(a.estado));
  return {
    facturado: fact.reduce((s, a) => s + totalDe(a), 0), preparado: prep.reduce((s, a) => s + totalDe(a), 0),
    actasFacturadas: fact.length, actasSinEnviar: prep.length, anuladas: lista.length - vigentes.length
  };
}

// ── El universo: los equipos del inventario en las zonas de la UT ─────────────────────────────────────────────────
/**
 * Los equipos del inventario (`datos` del generador: {ots, tpts}): [{clave, matricula, tipo:'trafo'|'tpt', trafo,
 * sinTrafo, zona, departamento, subestacion, ot}] y los repetidos. El TPT toma la ubicación y la OT de su trafo (por su
 * código); si su trafo no está entre los trafos del inventario, queda sin zona y `sinTrafo` lo dice.
 */
export function equiposDelInventario(datos) {
  const ots = Array.isArray(datos && datos.ots) ? datos.ots : [];
  const tpts = Array.isArray(datos && datos.tpts) ? datos.tpts : [];
  const porClave = new Map();
  const repetidos = [];
  const agregar = (e) => { if (porClave.has(e.clave)) repetidos.push(e.matricula); else porClave.set(e.clave, e); };
  for (const o of ots) {
    const matricula = texto(o && o.matricula);
    const clave = codigo(matricula);
    if (!clave) continue;
    agregar({ clave, matricula, tipo: 'trafo', trafo: '', sinTrafo: false, zona: texto(o.zona), departamento: texto(o.departamento), subestacion: texto(o.subestacion), ot: textoOt(o.ot) });
  }
  for (const p of tpts) {
    const matricula = texto(p && p.matricula);
    const clave = codigo(matricula);
    if (!clave) continue;
    const t = porClave.get(codigo(p.trafo));
    const deTrafo = t && t.tipo === 'trafo' ? t : null;
    agregar({
      clave, matricula, tipo: 'tpt', trafo: deTrafo ? deTrafo.matricula : texto(p.trafo), sinTrafo: !deTrafo, zona: deTrafo ? deTrafo.zona : '',
      departamento: deTrafo ? deTrafo.departamento : '', subestacion: deTrafo ? deTrafo.subestacion : '', ot: deTrafo ? deTrafo.ot : ''
    });
  }
  return { equipos: [...porClave.values()], porClave, repetidos };
}

// ── El orden: zona y departamento como el esquema de SGM ─────────────────────────────────────────────────────────
const posZona = (z) => { const i = ZONAS_UT.findIndex((x) => codigo(x.value) === codigo(z) || codigo(x.label) === codigo(z)); return i < 0 ? ZONAS_UT.length : i; };
const posDepto = (z, d) => {
  const zona = ZONAS_UT[posZona(z)];
  const i = zona ? zona.departamentos.findIndex((x) => codigo(x) === codigo(d)) : -1;
  return i < 0 ? 99 : i;
};
/** Zona y departamento en el orden del esquema (los que el esquema no conoce, al final y por nombre). */
const ordenLugar = (a, b) => posZona(a.zona) - posZona(b.zona) || posDepto(a.zona, a.departamento) - posDepto(b.zona, b.departamento)
  || a.departamento.localeCompare(b.departamento, 'es');
/** Zona y departamento (esquema), subestación, el trafo con sus TPT detrás, y la matrícula. */
export function ordenEquipos(a, b) {
  return ordenLugar(a, b) || a.subestacion.localeCompare(b.subestacion, 'es')
    || (a.tipo === 'tpt' ? a.trafo : a.matricula).localeCompare(b.tipo === 'tpt' ? b.trafo : b.matricula, 'es')
    || (a.tipo === 'tpt') - (b.tipo === 'tpt') || a.matricula.localeCompare(b.matricula, 'es');
}

/** El valor de unas filas, o null si a una le falta (el catálogo no trae los ítems). */
const sumaValores = (filas) => (filas.some((f) => f.valor == null) ? null : filas.reduce((s, f) => s + f.valor, 0));
const cuenta = (filas) => ({ total: filas.length, trafos: filas.filter((f) => f.tipo === 'trafo').length, tpts: filas.filter((f) => f.tipo === 'tpt').length });

/** Las filas en bloques por zona y departamento: [{zona, departamento, filas, valor:null}] en el orden del esquema. */
function bloquesPorLugar(filas) {
  const m = new Map();
  for (const f of filas) {
    const k = codigo(f.zona) + '|' + codigo(f.departamento);
    let b = m.get(k);
    if (!b) { b = { zona: f.zona, departamento: f.departamento, filas: [], valor: null }; m.set(k, b); }
    b.filas.push(f);
  }
  return [...m.values()].sort(ordenLugar);
}

/** Cada equipo de unas actas (de tipo conocido) por su código: [{id, nombre, tipo, estado, valor, matricula, transporte}]. */
function equiposEnActas(actas) {
  const m = new Map();
  for (const a of actas) {
    if (!TIPOS.includes(a.tipo)) continue;          // la regla de Firestore exige el tipo: un acta sin él no cuenta
    for (const e of Array.isArray(a.equipos) ? a.equipos : []) {
      const clave = codigo(e && e.matricula);
      if (!clave) continue;
      const x = m.get(clave) || [];
      x.push({ id: texto(a.id), nombre: texto(a.nombre), tipo: a.tipo, estado: texto(a.estado), valor: subtotalEquipo(e), matricula: texto(e.matricula), transporte: llevaTransporte(e) });
      m.set(clave, x);
    }
  }
  return m;
}
/** Los tipos en los que el equipo está en MÁS DE UN acta vigente (se cobraría dos veces). */
const tiposRepetidos = (xs) => TIPOS.filter((t) => actasDistintas(xs.filter((x) => x.tipo === t)) > 1);
/** «Está en 2 actas CIDET (X · Y): revise que no se cobre dos veces.», por cada tipo repetido. */
const avisoRepetidos = (xs, tipos) => tipos.map((t) => {
  const suyas = xs.filter((x) => x.tipo === t);
  return `Está en ${actasDistintas(suyas)} actas ${t} (${nombresDe(suyas).join(' · ')}): revise que no se cobre dos veces.`;
}).join(' ');
/** « (el acta X está anulada: no cuenta)» si el equipo está en actas ANULADAS de esos tipos; si no, ''. */
const notaAnuladas = (anul, tipos) => {
  const n = nombresDe(anul.filter((x) => tipos.includes(x.tipo)));
  if (!n.length) return '';
  return n.length === 1 ? ` (el acta ${n[0]} está anulada: no cuenta)` : ` (las actas ${n.join(' · ')} están anuladas: no cuentan)`;
};

// ── El cálculo ─────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Los pendientes de la UT con el inventario y las actas (99 §244.10).
 * @param {object} p
 * @param {object}   p.inventario  `datos` del generador de Aceite ({ots, tpts, catalogo})
 * @param {object[]} p.actas       las actas registradas (las anuladas no cuentan)
 * @returns {{marca:string, facturados:object[], aMedias:object[], preparada:object[], sinActa:object[], enActasFuera:object[],
 *   bloquesPreparada:object[], bloquesSinActa:object[], resumen:object}}
 *   cada fila: {clave, matricula, tipo, trafo, sinTrafo, zona, departamento, subestacion, ot, grupo, actas:[{id, nombre,
 *   tipo, estado, valor}], falta:string[], valor, tipoValor:'real'|'estimado'|'', conTransporte, transporteEnActas:string[],
 *   repetidos:string[], nota}.
 */
export function calcularPendientesInventario({ inventario, actas } = {}) {
  const inv = equiposDelInventario(inventario);
  const precios = preciosDe(inventario && inventario.catalogo);
  const porEquipo = valorPorEquipo(precios);
  const transporte = precios.has(ITEMS_ESTIMADO.transporte) ? Math.round(precios.get(ITEMS_ESTIMADO.transporte)) : null;
  const sinCatalogo = porEquipo == null || transporte == null;

  // Las actas vigentes (no anuladas) de un tipo conocido; cada equipo con su valor real en cada una. Las anuladas, aparte:
  // no cuentan, pero la nota lo dice cuando el equipo está en una.
  const lista = (actas || []).filter(Boolean);
  const vigentes = lista.filter((a) => a.estado !== 'anulada');
  const sinTipo = vigentes.filter((a) => !TIPOS.includes(a.tipo)).length;
  const enActas = equiposEnActas(vigentes);
  const enAnuladas = equiposEnActas(lista.filter((a) => a.estado === 'anulada'));

  const universo = inv.equipos.filter((e) => esZonaUt(e.zona));
  const enUniverso = new Set(universo.map((e) => e.clave));
  const inventarioFuera = inv.equipos.filter((e) => !enUniverso.has(e.clave));
  const facturados = []; const aMedias = []; const preparada = []; const sinActa = [];
  const conEstado = (xs) => unicos(xs.map((x) => `${x.nombre} (${ETIQUETA_ESTADO[x.estado] || 'estado desconocido'})`));
  const sumaReal = (xs) => xs.reduce((s, x) => s + x.valor, 0);
  for (const e of universo) {
    const xs = enActas.get(e.clave) || [];
    const anul = enAnuladas.get(e.clave) || [];
    const repetidos = tiposRepetidos(xs);
    const fila = {
      ...e, grupo: '', actas: xs.map(({ id, nombre, tipo, estado, valor }) => ({ id, nombre, tipo, estado, valor })), falta: [], valor: null, tipoValor: '',
      conTransporte: false, transporteEnActas: [], repetidos, nota: ''
    };
    const enviadas = (t) => xs.filter((x) => x.tipo === t && esFacturada(x.estado));
    const sinEnviar = xs.filter((x) => !esFacturada(x.estado));
    const conTipo = TIPOS.filter((t) => enviadas(t).length);
    if (conTipo.length === TIPOS.length) {
      fila.grupo = GRUPOS_INVENTARIO.facturado;
      fila.nota = 'Facturado en: ' + TIPOS.flatMap((t) => nombresDe(enviadas(t))).join(' · ') + '.';
      const otras = nombresDe(sinEnviar);
      if (otras.length) fila.nota += ` También está en ${lasActas(otras)}, sin enviar: ${otras.length === 1 ? 'revísela antes de enviarla' : 'revíselas antes de enviarlas'} (se cobraría dos veces).`;
      else if (repetidos.length) fila.nota = juntar(fila.nota, avisoRepetidos(xs, repetidos));
      facturados.push(fila);
    } else if (conTipo.length) {
      const tiene = conTipo[0];
      const falta = TIPOS.filter((t) => t !== tiene);
      const delOtro = sinEnviar.filter((x) => falta.includes(x.tipo));      // SOLO el tipo que falta: el valor de esa parte
      fila.grupo = GRUPOS_INVENTARIO.aMedias;
      fila.falta = falta;
      const suyas = unicos(enviadas(tiene).map((x) => `${x.nombre}, ${ETIQUETA_ESTADO[x.estado]}`));
      fila.nota = juntar(`Su acta ${tiene} está enviada o aprobada (${suyas.join(' · ')}); le falta el acta ${falta.join(' y el acta ')}`
        + (delOtro.length ? `, que está en ${lasActas(nombresDe(delOtro))}, sin enviar: ${nombresDe(delOtro).length === 1 ? 'falta enviarla' : 'falta enviar una'}.`
          : `: no está en ningún acta ${falta.join(' ni ')} vigente${notaAnuladas(anul, falta)}.`),
      repetidos.length ? avisoRepetidos(xs, repetidos) : '');
      if (delOtro.length) { fila.valor = sumaReal(delOtro); fila.tipoValor = 'real'; }
      aMedias.push(fila);
    } else if (xs.length) {
      fila.grupo = GRUPOS_INVENTARIO.preparada;
      fila.falta = TIPOS.filter((t) => !xs.some((x) => x.tipo === t));
      fila.valor = sumaReal(xs);
      fila.tipoValor = 'real';
      fila.nota = juntar(
        fila.falta.length ? `Solo está en el acta ${TIPOS.filter((t) => !fila.falta.includes(t)).join(' y ')}; le falta el acta ${fila.falta.join(' y el acta ')}${notaAnuladas(anul, fila.falta)}.` : '',
        repetidos.length ? avisoRepetidos(xs, repetidos) : '');
      preparada.push(fila);
    } else {
      fila.grupo = GRUPOS_INVENTARIO.sinActa;
      const n = nombresDe(anul);
      if (n.length) fila.nota = `Estaba en ${lasActas(n)}, que ${n.length === 1 ? 'está anulada: no cuenta' : 'están anuladas: no cuentan'}.`;
      sinActa.push(fila);
    }
  }
  // Lo que está en actas vigentes y no en el universo: con sus actas, su estado y el motivo, para revisarlo a mano.
  const enActasFuera = [];
  for (const [clave, xs] of enActas) {
    if (enUniverso.has(clave)) continue;
    const i = inv.porClave.get(clave);
    const motivo = !i ? 'No está en el inventario del generador de Aceite: revise cómo está escrita la matrícula en el acta.'
      : i.sinTrafo ? `El inventario del generador de Aceite lo tiene como TPT ${i.trafo ? 'de ' + i.trafo + ', y ese trafo no está entre sus trafos' : 'sin su trafo'}: no se sabe su zona.`
        : !codigo(i.zona) ? 'El inventario del generador de Aceite lo tiene sin zona: no entra en los equipos de la UT.'
          : `El inventario del generador de Aceite lo tiene en la Zona ${etiquetaZona(i.zona)}, donde la UT no factura.`;
    const suyas = conEstado(xs);
    enActasFuera.push({
      clave, matricula: i ? i.matricula : xs[0].matricula, tipo: i ? i.tipo : '', trafo: i ? i.trafo : '', sinTrafo: !!(i && i.sinTrafo), zona: i ? i.zona : '',
      departamento: i ? i.departamento : '', subestacion: i ? i.subestacion : '', ot: i ? i.ot : '', enInventario: !!i, grupo: GRUPOS_INVENTARIO.fuera,
      actas: xs.map(({ id, nombre, tipo, estado, valor }) => ({ id, nombre, tipo, estado, valor })), falta: [],
      valor: sumaReal(xs), tipoValor: 'real', conTransporte: false, transporteEnActas: [], repetidos: tiposRepetidos(xs),
      nota: motivo + ` Está en ${suyas.length === 1 ? 'el acta' : 'las actas'} ${suyas.join(' · ')}.`
    });
  }
  for (const xs of [facturados, aMedias, preparada, sinActa]) xs.sort(ordenEquipos);
  enActasFuera.sort((a, b) => a.matricula.localeCompare(b.matricula, 'es'));

  // Dónde ya está el transporte (ítem 11) en un acta vigente: por departamento y subestación (las del inventario).
  const transporteEn = new Map();
  for (const [clave, xs] of enActas) {
    const i = inv.porClave.get(clave);
    if (!i || !codigo(i.subestacion)) continue;
    const k = codigo(i.departamento) + '|' + codigo(i.subestacion);
    for (const x of xs) if (x.transporte) transporteEn.set(k, unicos([...(transporteEn.get(k) || []), x.nombre]));
  }
  // El valor ESTIMADO de «Sin acta», fila por fila: el del equipo y, en la PRIMERA fila de cada subestación (y
  // departamento) del bloque, el transporte. La suma de un bloque es la de sus filas (= valorDeBloque, la regla publicada
  // de 99 §244: una prueba lo fija).
  const bloquesSinActa = bloquesPorLugar(sinActa);
  for (const b of bloquesSinActa) {
    const vistas = new Set();
    for (const f of b.filas) {
      const k = codigo(f.departamento) + '|' + codigo(f.subestacion);
      f.conTransporte = !sinCatalogo && !vistas.has(k);
      vistas.add(k);
      f.valor = sinCatalogo ? null : porEquipo + (f.conTransporte ? transporte : 0);
      f.tipoValor = sinCatalogo ? '' : 'estimado';
      if (f.conTransporte && transporteEn.has(k)) {
        f.transporteEnActas = transporteEn.get(k);
        f.nota = juntar(f.nota, `En esta subestación el transporte (ítem 11) ya está en ${lasActas(f.transporteEnActas)}: si este equipo va en la misma visita, el estimado baja ${formatoCOP(transporte)}.`);
      }
    }
    b.valor = sumaValores(b.filas);
  }
  const bloquesPreparada = bloquesPorLugar(preparada);
  for (const b of bloquesPreparada) b.valor = sumaValores(b.filas);

  const transportesYa = sinActa.filter((f) => f.transporteEnActas.length).length;
  const resumen = {
    universo: cuenta(universo),
    inventarioFuera: {
      total: inventarioFuera.length, sinZona: inventarioFuera.filter((e) => !codigo(e.zona)).length,
      tptSinTrafo: inventarioFuera.filter((e) => e.sinTrafo).length
    },
    repetidosInventario: inv.repetidos.length,
    actasRegistradas: lista.length,
    actasVigentes: vigentes.length,
    actasAnuladas: lista.length - vigentes.length,
    actasSinTipo: sinTipo,
    facturados: cuenta(facturados),
    aMedias: { ...cuenta(aMedias), valor: aMedias.reduce((s, f) => s + (f.valor || 0), 0) },
    preparada: { ...cuenta(preparada), valor: preparada.reduce((s, f) => s + f.valor, 0) },
    sinActa: {
      ...cuenta(sinActa), valor: sinCatalogo ? null : sumaValores(sinActa),
      transportesYaEnActa: transportesYa, valorTransportesYaEnActa: sinCatalogo ? null : transportesYa * transporte
    },
    enActasFuera: { total: enActasFuera.length, valor: enActasFuera.reduce((s, f) => s + f.valor, 0) },
    facturadosConActaSinEnviar: facturados.filter((f) => f.actas.some((x) => !esFacturada(x.estado))).length,
    enVariasActasDelMismoTipo: [...facturados, ...aMedias, ...preparada].filter((f) => f.repetidos.length).length,
    sinCatalogo
  };
  return { marca: MARCA_PENDIENTES_INVENTARIO, facturados, aMedias, preparada, sinActa, enActasFuera, bloquesPreparada, bloquesSinActa, resumen };
}
