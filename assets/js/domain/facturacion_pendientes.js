// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · equipos pendientes por facturar de la UT CIDET-CDM (99 §244)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §244): «¿cuáles son los equipos que hacen falta por facturar?». Se CALCULA en vivo (no se
// guarda: lo derivado se corrige en su fuente, L-138) con tres fuentes, cada una con su fecha en pantalla:
//   · las ODT del ÚLTIMO corte guardado en Indicadores (odt_afinia_cortes, versión 3: trae la fecha de ejecución y el
//     equipo de cada ODT) que tenga ODT de la UT;
//   · el inventario del generador de Aceite (facturacion_generadores/aceite-cidet-cdm: `ots` y `tpts`) y su catálogo;
//   · las actas registradas en facturacion_actas que NO estén anuladas.
// Reglas (decisiones del Ingeniero):
//   · la UT CIDET-CDM se factura SOLO en dos de las tres zonas operativas de SGM (ZONAS_UT: todas las de
//     domain/schema.js salvo ZONA_SIN_UT; la prueba fija el conjunto exacto). Los nombres de zonas y departamentos
//     salen del esquema de SGM y no se escriben aquí: la revisión de literales del módulo los tomaría por lugares de
//     un acta (los generadores traen lugares de ejemplo);
//   · la zona del equipo en el inventario del contrato manda sobre la del informe de Afinia, en UN sentido (99 §244.9):
//     si la ODT se reconoce con un equipo que el inventario tiene en una zona del esquema donde la UT no factura, la ODT
//     sale de los pendientes aunque el informe diga una zona de la UT (cuenta en «otras zonas» y se lista aparte). Una
//     ODT que el informe pone fuera de las zonas de la UT sigue fuera, diga lo que diga el inventario. Un equipo sin
//     zona, o con una que el esquema no conoce, sigue la de la ODT. Ningún lugar se escribe aquí: lo dice el dato;
//   · cada servicio se cobra en DOS actas: la CIDET (análisis) y la CDM (toma de muestras). Un acta CUBRE una ODT si
//     está registrada, no anulada, trae su equipo y su servicio (desde–hasta) contiene la fecha de la ODT (la de
//     ejecución; si no la trae, la prevista). Es por SERVICIO, no por equipo: un equipo con dos ODT (en dos meses
//     distintos) y una sola pareja de actas deja la otra pendiente. Una ODT ejecutada está FACTURADA solo si la cubren un
//     acta CIDET y un acta CDM; si la cubre solo una, va a «facturadas a medias» con lo que falta (1.ª revisión de 99
//     §244: así anular un acta sí devuelve sus equipos a pendientes, o a medias si la otra sigue vigente);
//   · segunda oportunidad por la fecha PREVISTA, solo si la ejecución es ANTERIOR al inicio del servicio del acta y la
//     prevista cae dentro (el informe de Afinia trae ejecuciones digitadas antes de la fecha prevista: medido con los
//     datos reales en la prueba de aceptación de 99 §244; sin esto, una ODT ya cobrada salía pendiente y se podía facturar
//     dos veces). Una ejecución POSTERIOR al fin del servicio no se da por facturada, pero si un acta trae su equipo y su
//     fecha prevista, la fila lo dice (2.ª revisión: se podría volver a cobrar). Las que cuentan por la prevista llevan
//     su nota y la pantalla las muestra a la vista. El primer y el último día del servicio cuentan;
//   · grupos: ejecutadas sin facturar (CERRADA o EJECUTADA), facturadas a medias, sin ejecutar (GENERADA; si un acta la
//     cubre se queda aquí con una nota: algo cobrado sin ejecutar se revisa) y sin reconocer (no se pudo saber qué equipo
//     es: se revisa a mano). Las NO EJECUTADA, INACTIVA u otro estado no se facturan: solo se cuentan;
//   · un trafo que no está facturado arrastra sus TPT del inventario que no estén facturados EN ESE MISMO SERVICIO (la
//     misma regla de cobertura, con la fecha de la ODT del trafo), salvo el TPT que tiene su propia ODT ese mes (ya
//     tiene su fila: cada matrícula cuenta una vez). Los TPT sin facturar de un trafo YA facturado van a su propio grupo
//     a la vista (un TPT quitado del acta por error no se pierde). 2.ª revisión de 99 §244.
// Reconocer el equipo del texto libre «EQUIPO» de la ODT (viene escrito de muchas formas, con errores de digitación):
//   (1) un código del texto (solo letras y cifras, sin tildes) igual a la matrícula del inventario escrita igual;
//   (2) la serie tras «NS.» igual a la del inventario (hay series repetidas: solo vale si la subestación también coincide);
//   (3) la subestación (también con la «Ñ» que Afinia entrega como «Q») y el número del trafo (T1, T2…) si dejan un solo
//       candidato (o la subestación tiene un solo trafo y el texto no dice el número).
//   En (2) y (3), si la ODT trae zona, primero se queda con los candidatos del inventario de ESA zona (hay subestaciones
//   con el mismo nombre en dos zonas: sin esto, una ODT de una zona se podría reconocer con el trafo de la otra).
// Valor ESTIMADO con el catálogo del contrato (como normalizarActa/armarActas del generador): por equipo, los ítems 1 y
// 2 (laboratorio), el 13 y dos veces el 9 y el 10 (uno por muestra); el 11 una vez por subestación, departamento y mes.
// Puro: sin DOM ni Firebase (se prueba en Node con datos INVENTADOS). Archivo NUEVO (G-006 / L-102).
// ══════════════════════════════════════════════════════════════════════════════

import { codigo, normalizar, esIso, fechaDMA as dma, TIPOS } from './facturacion_actas.js';
import { ultimoCorteDeTodos } from './odt_afinia_ind_lectores.js';
import { corteTraeEjecucion } from './odt_afinia_cumplimiento.js';
import { ZONAS, DEPARTAMENTOS } from './schema.js';

/** El contratista tal como lo escribe Afinia en el informe de ODT (se compara solo por letras y cifras). */
export const EMPRESA_UT = 'UNION TEMPORAL CIDET - CDM';
/**
 * Decisión del Ingeniero (99 §244): la UT CIDET-CDM NO se factura en esta zona operativa (la segunda de la lista de
 * zonas de domain/schema.js)… El nombre no se escribe: la revisión de literales del módulo lo tomaría por un lugar de
 * un acta. tests/facturacion_pendientes.test.js fija cuál es y cuáles quedan: si el esquema cambia de orden, falla.
 */
export const ZONA_SIN_UT = ZONAS[1].value;
/** …y sí en todas las demás de SGM (domain/schema.js): {value, label, departamentos: [label]} en el orden del esquema. */
export const ZONAS_UT = Object.freeze(ZONAS.filter((z) => z.value !== ZONA_SIN_UT).map((z) => Object.freeze({
  value: z.value, label: z.label, departamentos: Object.freeze(DEPARTAMENTOS.filter((d) => d.zona === z.value).map((d) => d.label))
})));
/**
 * La etiqueta de un departamento para la PANTALLA (la del esquema de SGM: con mayúscula inicial y su tilde), venga como
 * venga escrito (el acta lo guarda como lo dice el nombre del archivo, en mayúsculas y a veces sin tilde). Si no está en
 * el esquema, tal cual. Solo presentación: lo guardado no cambia (2.ª revisión de 99 §244).
 */
export function etiquetaDepartamento(v) {
  const k = codigo(v);
  const d = k ? DEPARTAMENTOS.find((x) => codigo(x.label) === k || codigo(x.value) === k) : null;
  return d ? d.label : texto(v);
}
/** La etiqueta de una zona para la pantalla (la del esquema de SGM); si el acta trae varias («A / B»), una por una. */
export function etiquetaZona(v) {
  return texto(v).split('/').map((z) => {
    const k = codigo(z);
    const x = k ? ZONAS.find((y) => codigo(y.value) === k || codigo(y.label) === k) : null;
    return x ? x.label : z.trim();
  }).filter(Boolean).join(' / ');
}
/** «la Zona X (A y B) y la Zona Y» (para la pantalla). */
export const textoZonasUt = () =>ZONAS_UT.map((z) => 'la Zona ' + z.label + (z.departamentos.length && !(z.departamentos.length === 1 && codigo(z.departamentos[0]) === codigo(z.label)) ? ' (' + z.departamentos.join(' y ') + ')' : '')).join(' y ');
/** Estados de Afinia que cuentan como ejecutados (se facturan) y el de las que aún no se ejecutan. */
export const ESTADOS_EJECUTADA = Object.freeze(['CERRADA', 'EJECUTADA']);
export const ESTADO_SIN_EJECUTAR = 'GENERADA';
/** Ítems del valor estimado (TIPOS_ACTA, ITEMS_POR_DEFECTO, ITEMS_POR_MUESTRA e ITEM_TRANSPORTE del generador). */
export const ITEMS_ESTIMADO = Object.freeze({ porEquipo: Object.freeze([1, 2, 13]), porMuestra: Object.freeze([9, 10]), muestras: 2, transporte: 11 });
export const COMO = Object.freeze({ codigo: 'por su código', serie: 'por su serie', subestacion: 'por la subestación y el número del trafo' });

const texto = (v) => (v == null ? '' : String(v).trim());
/** ¿Es la UT CIDET-CDM? (sin depender de tildes, guiones ni espacios). */
export const esEmpresaUt = (v) => codigo(v) === codigo(EMPRESA_UT);
export const esZonaUt = (v) => ZONAS_UT.some((z) => codigo(z.value) === codigo(v));
/** ¿Es una zona del esquema de SGM (por su valor o su etiqueta) donde la UT NO factura? Vacía o desconocida: no (99 §244.9). */
const esZonaSinUt = (v) => !!codigo(v) && !esZonaUt(v) && ZONAS.some((z) => codigo(z.value) === codigo(v) || codigo(z.label) === codigo(v));

// ── El corte de ODT ────────────────────────────────────────────────────────────────────────────────────────────
/** ¿Tiene el corte ODT de la UT? (por su lista `porEmpresa`, sin leer sus partes). */
export const corteTieneUt = (c) => !!(c && Array.isArray(c.porEmpresa) && c.porEmpresa.some((g) => g && esEmpresaUt(g.clave)));
/** El último corte (por la fecha de sus datos) de los que tienen ODT de la UT, o null. */
export const elegirCorteUt = (cortes) => ultimoCorteDeTodos((cortes || []).filter(corteTieneUt));
/**
 * ¿Sirve el corte leído para calcular? {ok, motivo}. Hace falta la versión 3 (fecha de ejecución y equipo de cada ODT)
 * y el corte COMPLETO (todas sus partes): si no, se avisa y no se calcula (nunca un «sin pendientes» falso).
 */
export function revisarCorte(leido) {
  const c = leido && leido.corte;
  if (!c) return { ok: false, motivo: 'No se pudo leer el corte de ODT.' };
  if (!corteTraeEjecucion(c)) {
    return { ok: false, motivo: 'El último corte de ODT con la UT se guardó antes de que se guardaran la fecha de ejecución y el equipo de cada ODT: con él no se pueden calcular los pendientes. Guarde un corte nuevo en Firma de ODT › Indicadores con el informe de Afinia.' };
  }
  if (!leido.completo) {
    return { ok: false, motivo: 'El último corte de ODT está incompleto (le faltan partes o trae ODT dañadas): no se calculan los pendientes para no mostrar algo falso. Guarde un corte nuevo en Firma de ODT › Indicadores.' };
  }
  return { ok: true, motivo: '' };
}

// ── El inventario del generador ────────────────────────────────────────────────────────────────────────────────
/** Una subestación escrita «NOMBRE (DEPARTAMENTO)» → {nombre, depto} como códigos. */
function partirSub(s) {
  const t = normalizar(s);
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(t);
  return m ? { nombre: codigo(m[1]), depto: codigo(m[2]) } : { nombre: codigo(t), depto: '' };
}
/** Las formas de una subestación del inventario: tal cual y con la «Ñ» como «Q» (así llega a veces en el informe de Afinia). */
function formasSub(s) {
  const base = partirSub(s).nombre;
  const conQ = partirSub(texto(s).toUpperCase().replace(/Ñ/g, 'Q')).nombre;
  return base === conQ ? [base] : [base, conQ];
}
/** El número del trafo en un código («T1…», «T12…»), o null. */
export function numeroTrafo(cod) {
  const m = /^T(\d{1,2})(?!\d)/.exec(texto(cod));
  return m ? +m[1] : null;
}
const textoOt = (v) => (v == null ? '' : typeof v === 'number' && Number.isFinite(v) ? String(Math.trunc(v)) : texto(v));

/**
 * El índice del inventario (`datos` del generador: {ots, tpts}): cada equipo {matricula, tipo:'trafo'|'tpt', subestacion,
 * departamento, zona, ot, serie, trafo, formasSub}. Un TPT toma la ubicación y la OT de su transformador.
 */
export function indiceInventario(datos) {
  const ots = Array.isArray(datos && datos.ots) ? datos.ots : [];
  const tpts = Array.isArray(datos && datos.tpts) ? datos.tpts : [];
  const trafos = ots.filter((o) => o && texto(o.matricula)).map((o) => ({
    matricula: texto(o.matricula), tipo: 'trafo', subestacion: texto(o.subestacion), departamento: texto(o.departamento),
    zona: texto(o.zona), ot: textoOt(o.ot), serie: texto(o.sn), trafo: ''
  }));
  const porMatricula = new Map(trafos.map((t) => [t.matricula, t]));
  const deTpt = tpts.filter((p) => p && texto(p.matricula)).map((p) => {
    const t = porMatricula.get(texto(p.trafo)) || {};
    return { matricula: texto(p.matricula), tipo: 'tpt', subestacion: t.subestacion || '', departamento: t.departamento || '', zona: t.zona || '', ot: t.ot || '', serie: texto(p.serie), trafo: texto(p.trafo) };
  });
  const todos = [...trafos, ...deTpt];
  for (const e of todos) e.formasSub = formasSub(e.subestacion);
  const agregar = (m, k, e) => { if (!k) return; const x = m.get(k); if (x) x.push(e); else m.set(k, [e]); };
  const porCodigo = new Map(); const porSerie = new Map(); const tptsDe = new Map();
  for (const e of todos) {
    agregar(porCodigo, codigo(e.matricula), e);
    const s = codigo(e.serie);
    if (s.length >= 4) agregar(porSerie, s, e);
    if (e.tipo === 'tpt') agregar(tptsDe, e.trafo, e);
  }
  return { todos, trafos, porCodigo, porSerie, tptsDe };
}

/** ¿La subestación escrita en la ODT es la de este equipo del inventario? (con el departamento si la ODT lo trae). */
function mismaSub(subOdt, e) {
  const a = partirSub(subOdt);
  if (!a.nombre || !e.formasSub.includes(a.nombre)) return false;
  return !a.depto || !codigo(e.departamento) || a.depto === codigo(e.departamento);
}

/**
 * Los candidatos de la zona de la ODT (1.ª revisión de 99 §244): si la ODT trae zona, los del inventario de esa zona; si
 * ninguno es de esa zona, solo los que en el inventario no tienen zona (uno de OTRA zona nunca se toma). Sin zona en la
 * ODT, todos.
 */
function deSuZona(xs, zona) {
  const z = codigo(zona);
  if (!z) return xs;
  const misma = xs.filter((e) => codigo(e.zona) === z);
  return misma.length ? misma : xs.filter((e) => !codigo(e.zona));
}

/**
 * El equipo de una ODT: {equipo, como: 'codigo'|'serie'|'subestacion'} o null si no se pudo saber cuál es.
 * @param {{equipo:string, subestacion:string, zona?:string}} odt
 * @param {object} ind  de indiceInventario
 */
export function reconocerEquipo(odt, ind) {
  const libre = normalizar(odt && odt.equipo);
  const sub = texto(odt && odt.subestacion);
  const zona = texto(odt && odt.zona);
  const palabras = libre.split(/[\s,;]+/).map(codigo).filter(Boolean);
  const unicos = (xs) => [...new Set(xs)];
  const conSub = (xs) => (sub ? xs.filter((e) => mismaSub(sub, e)) : []);
  // (1) Un código del texto igual a una matrícula del inventario.
  const c1 = unicos(palabras.filter((p) => p.length >= 4).flatMap((p) => ind.porCodigo.get(p) || []));
  if (c1.length === 1) return { equipo: c1[0], como: 'codigo' };
  if (c1.length > 1) { const f = conSub(c1); if (f.length === 1) return { equipo: f[0], como: 'codigo' }; }
  // (2) La serie tras «NS.»: solo si la subestación de la ODT también coincide (hay series repetidas en el inventario),
  //     entre los candidatos de la zona de la ODT.
  const ns = /(?:^|[^A-Z0-9])NS\s*\.?\s*([^\s]+)/.exec(libre);
  if (ns) {
    const s = codigo(ns[1]);
    const c2 = deSuZona(s.length >= 4 ? unicos(ind.porSerie.get(s) || []) : [], zona);
    const f = sub ? conSub(c2) : (c2.length === 1 ? c2 : []);
    if (f.length === 1) return { equipo: f[0], como: 'serie' };
  }
  // (3) La subestación y el número del trafo, si dejan un solo candidato (también entre los de la zona de la ODT).
  if (sub) {
    const cand = deSuZona(ind.trafos.filter((e) => mismaSub(sub, e)), zona);
    const num = palabras.map(numeroTrafo).find((n) => n != null);
    const f = num != null ? cand.filter((e) => numeroTrafo(codigo(e.matricula)) === num) : cand;
    if (f.length === 1) return { equipo: f[0], como: 'subestacion' };
  }
  return null;
}

// ── El valor estimado ──────────────────────────────────────────────────────────────────────────────────────────
/** {id → precio} del catálogo del generador. */
export function preciosDe(catalogo) {
  const m = new Map();
  for (const it of Array.isArray(catalogo) ? catalogo : []) {
    const id = Number(it && it.id); const p = Number(it && it.precio);
    if (Number.isInteger(id) && Number.isFinite(p) && p >= 0) m.set(id, p);
  }
  return m;
}
/** El valor estimado de un equipo sin el transporte (null si al catálogo le falta un ítem). */
export function valorPorEquipo(precios) {
  const ids = [...ITEMS_ESTIMADO.porEquipo, ...ITEMS_ESTIMADO.porMuestra];
  if (!ids.every((id) => precios.has(id))) return null;
  return ITEMS_ESTIMADO.porEquipo.reduce((s, id) => s + Math.round(precios.get(id)), 0)
    + ITEMS_ESTIMADO.porMuestra.reduce((s, id) => s + Math.round(precios.get(id) * ITEMS_ESTIMADO.muestras), 0);
}
/**
 * El valor estimado de unas filas pendientes que irían en UNA misma acta (un departamento y un mes): cada equipo (el
 * trafo y los TPT que arrastra) más el transporte una vez por subestación. null si el catálogo no trae los ítems.
 */
export function valorDeBloque(filas, precios) {
  const porEquipo = valorPorEquipo(precios);
  if (porEquipo == null || !precios.has(ITEMS_ESTIMADO.transporte)) return null;
  const equipos = (filas || []).reduce((n, f) => n + 1 + (f.tpts ? f.tpts.length : 0), 0);
  const subs = new Set((filas || []).map((f) => codigo(f.departamento) + '|' + codigo(f.subestacion)));
  return equipos * porEquipo + subs.size * Math.round(precios.get(ITEMS_ESTIMADO.transporte));
}
/** Las filas en bloques por departamento y mes: [{departamento, mes, filas, valor}] (departamento, luego mes). */
export function bloquesDe(filas, precios) {
  const m = new Map();
  for (const f of filas || []) {
    const k = f.departamento + '|' + f.mes;
    let b = m.get(k);
    if (!b) { b = { departamento: f.departamento, mes: f.mes, filas: [], valor: null }; m.set(k, b); }
    b.filas.push(f);
  }
  const out = [...m.values()].sort((a, b) => a.departamento.localeCompare(b.departamento, 'es') || a.mes.localeCompare(b.mes));
  for (const b of out) { b.filas.sort(ordenFilas); b.valor = valorDeBloque(b.filas, precios); }
  return out;
}
const sumaValores = (bloques) => (bloques.some((b) => b.valor == null) ? null : bloques.reduce((s, b) => s + b.valor, 0));
const ordenFilas = (a, b) => (a.fecha || '').localeCompare(b.fecha || '') || a.nro.localeCompare(b.nro);

// ── La cobertura: qué actas cubren un equipo en una ODT ────────────────────────────────────────────────────────
/** Las actas vigentes que traen cada equipo: matrícula (como código) → [{nombre, tipo, desde, hasta}]. */
function actasPorEquipo(vigentes) {
  const m = new Map();
  for (const a of vigentes) {
    // Un acta sin tipo conocido o sin servicio no cubre nada (la regla de Firestore ya exige las dos cosas).
    if (!TIPOS.includes(a.tipo) || !esIso(a.servicioDesde) || !esIso(a.servicioHasta)) continue;
    for (const e of Array.isArray(a.equipos) ? a.equipos : []) {
      const k = codigo(e && e.matricula);
      if (!k) continue;
      const x = m.get(k) || [];
      x.push({ nombre: texto(a.nombre), tipo: a.tipo, desde: a.servicioDesde, hasta: a.servicioHasta });
      m.set(k, x);
    }
  }
  return m;
}
/**
 * La cobertura de un equipo en una ODT (99 §244, 1.ª revisión): por cada tipo (CIDET, CDM), las actas que la cubren.
 * Un acta cubre si su servicio contiene la fecha de la ODT; o, si la fecha es de EJECUCIÓN y es ANTERIOR al inicio del
 * servicio, si contiene la fecha prevista (segunda oportunidad). Una ejecución posterior al fin del servicio no cubre.
 * El primer y el último día del servicio CUENTAN (desde ≤ fecha ≤ hasta: las pruebas lo fijan).
 * Las actas que traen el equipo y contienen la fecha PREVISTA pero cuyo servicio terminó ANTES de la ejecución no cubren
 * (1.ª revisión), pero se devuelven en `despues` para avisarlo: la ODT ya está en un acta y se podría volver a cobrar
 * (2.ª revisión de 99 §244).
 * @param {object[]} lista  las actas del equipo (de actasPorEquipo)
 * @param {{fecha:string, deEjecucion:boolean, prevista:string}} cuando
 * @returns {{por:Object<string,string[]>, falta:string[], actas:string[], porPrevista:boolean, despues:object[]}}
 *   porPrevista: algún tipo queda cubierto SOLO por la fecha prevista; despues: [{nombre, tipo, desde, hasta}].
 */
function coberturaDe(lista, { fecha, deEjecucion, prevista }) {
  const xs = lista || [];
  const dentro = (f, x) => esIso(f) && x.desde <= f && f <= x.hasta;
  const directas = xs.filter((x) => dentro(fecha, x));
  const conPrevista = deEjecucion && esIso(prevista) && esIso(fecha);
  const previstas = conPrevista ? xs.filter((x) => fecha < x.desde && dentro(prevista, x)) : [];
  const despues = conPrevista ? xs.filter((x) => fecha > x.hasta && dentro(prevista, x)) : [];
  const por = {};
  let porPrevista = false;
  for (const t of TIPOS) {
    const d = directas.filter((x) => x.tipo === t);
    const p = d.length ? [] : previstas.filter((x) => x.tipo === t);
    if (p.length) porPrevista = true;
    por[t] = [...new Set([...d, ...p].map((x) => x.nombre))];
  }
  return { por, falta: TIPOS.filter((t) => !por[t].length), actas: [...new Set(TIPOS.flatMap((t) => por[t]))], porPrevista, despues };
}
/** «el acta CIDET» / «el acta CIDET y el acta CDM». */
const textoFalta = (falta) => falta.map((t) => 'el acta ' + t).join(' y ');
/** 'aaaa-mm-dd' → «dd/mm» (en las notas que ya nombran el acta, que dice su mes y su año). */
const dm = (iso) => (esIso(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '—');
/**
 * La nota de una ODT ejecutada DESPUÉS del servicio de un acta que trae su equipo y contiene su fecha prevista (2.ª
 * revisión de 99 §244): no se da por facturada, pero ya está en esa acta: se revisa antes de volver a cobrarla.
 */
function notaDespues(despues, fecha) {
  const vistas = new Map();
  for (const x of despues) if (!vistas.has(x.nombre)) vistas.set(x.nombre, `${x.nombre} (servicio ${dm(x.desde)}–${dm(x.hasta)})`);
  const actas = [...vistas.values()];
  return `Está en ${actas.length === 1 ? 'el acta' : 'las actas'} ${actas.join(' · ')} por su fecha prevista, pero se ejecutó el ${dm(fecha)}, después del servicio: revise antes de volver a cobrarla.`;
}

// ── El cálculo ─────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Los pendientes por facturar de la UT.
 * @param {object} p
 * @param {object[]} p.odts        las ODT del corte (versión 3)
 * @param {object}   p.inventario  `datos` del generador de Aceite ({ots, tpts, catalogo})
 * @param {object[]} p.actas       las actas registradas (las anuladas no cuentan)
 * @returns {{ejecutadasSinFacturar, aMedias, sinEjecutar, sinReconocer, facturadas, tptsDeFacturadas, bloques,
 *   bloquesSinEjecutar, resumen}}
 *   cada fila: {nro, fecha, deEjecucion, prevista, porPrevista, mes, estado, zona, subestacionOdt, equipoOdt, matricula,
 *   tipoEquipo, ot, departamento, subestacion, como, tpts, tptsAMedias, tptsConFila, actas, falta, despues, nota};
 *   resumen.fueraPorInventario: las ODT que salen porque el inventario tiene su equipo en una zona sin UT (99 §244.9):
 *   {nro, subestacion, matricula, zonaOdt, zonaInventario}.
 *   tptsDeFacturadas: los TPT sin facturar (en ese servicio) de trafos ya facturados: {nro, fecha, deEjecucion, mes,
 *   departamento, subestacion, ot, trafo, matricula, actasTrafo, actas, falta, nota}.
 */
export function calcularPendientes({ odts, inventario, actas }) {
  const ind = indiceInventario(inventario);
  const precios = preciosDe(inventario && inventario.catalogo);
  const vigentes = (actas || []).filter((a) => a && a.estado !== 'anulada');
  const porEquipo = actasPorEquipo(vigentes);
  const cobertura = (matricula, cuando) => coberturaDe(porEquipo.get(codigo(matricula)), cuando);
  const ejecutadasSinFacturar = []; const aMedias = []; const sinEjecutar = []; const sinReconocer = []; const facturadas = [];
  const tptsDeFacturadas = [];
  const otros = new Map();
  const resumen = { delUt: 0, fueraDeZona: 0, fueraPorInventario: [], enZonas: 0, otrosEstados: [], actasVigentes: vigentes.length, reconocidas: { codigo: 0, serie: 0, subestacion: 0 } };
  for (const o of odts || []) {
    if (!o || !esEmpresaUt(o.empresa)) continue;
    resumen.delUt++;
    if (!esZonaUt(o.zona)) { resumen.fueraDeZona++; continue; }
    // El equipo se reconoce ANTES de mirar el estado (99 §244.9): si el inventario del contrato lo tiene en una zona donde
    // la UT no factura, la ODT no es de la UT aunque el informe de Afinia diga una de sus zonas.
    const r = reconocerEquipo(o, ind);
    if (r && esZonaSinUt(r.equipo.zona)) {
      resumen.fueraDeZona++;
      resumen.fueraPorInventario.push({ nro: texto(o.nro), subestacion: r.equipo.subestacion || texto(o.subestacion), matricula: r.equipo.matricula, zonaOdt: texto(o.zona), zonaInventario: texto(r.equipo.zona) });
      continue;
    }
    resumen.enZonas++;
    const estado = normalizar(o.estado);
    const ejecutada = ESTADOS_EJECUTADA.includes(estado);
    if (!ejecutada && estado !== ESTADO_SIN_EJECUTAR) { otros.set(estado || '(sin estado)', (otros.get(estado || '(sin estado)') || 0) + 1); continue; }
    const deEjecucion = esIso(o.ejecucion);
    const prevista = esIso(o.prevista) ? o.prevista : '';
    const fecha = deEjecucion ? o.ejecucion : prevista;
    const cuando = { fecha, deEjecucion, prevista };
    const fila = {
      nro: texto(o.nro), fecha, deEjecucion, prevista, porPrevista: false, mes: fecha.slice(0, 7), estado, zona: texto(o.zona), subestacionOdt: texto(o.subestacion),
      equipoOdt: texto(o.equipo), matricula: r ? r.equipo.matricula : '', tipoEquipo: r ? r.equipo.tipo : '', ot: r ? r.equipo.ot : '',
      departamento: r ? r.equipo.departamento : '', subestacion: r ? r.equipo.subestacion : '', como: r ? r.como : '', tpts: [], tptsAMedias: [], tptsConFila: [],
      actas: [], falta: [], despues: [], nota: ''
    };
    if (!r) {
      fila.nota = 'No se pudo saber qué equipo es con el texto de la ODT y el inventario del generador: revísela a mano.';
      sinReconocer.push(fila);
      continue;
    }
    resumen.reconocidas[r.como]++;
    const cob = cobertura(fila.matricula, cuando);
    fila.actas = cob.actas;
    fila.falta = cob.falta;
    fila.porPrevista = cob.porPrevista;
    const notaPrevista = cob.porPrevista
      ? ` (por su fecha prevista, ${dma(prevista)}: su ejecución, ${dma(fecha)}, es anterior al servicio del acta; revísela)`
      : '';
    if (ejecutada && !cob.falta.length) {
      fila.nota = 'Facturada en: ' + cob.actas.join(' · ') + notaPrevista;
      facturadas.push(fila);
      // Un trafo facturado: sus TPT que NO estén en las actas de ese mismo servicio (con la misma regla de cobertura)
      // salen a la vista, para que un TPT quitado del acta por error no se pierda (2.ª revisión de 99 §244).
      if (r.equipo.tipo === 'trafo') {
        for (const t of ind.tptsDe.get(r.equipo.matricula) || []) {
          const c = cobertura(t.matricula, cuando);
          if (!c.falta.length) continue;
          const trafoEn = `Su trafo ${r.equipo.matricula} está facturado (${cob.actas.join(' · ')})`;
          tptsDeFacturadas.push({
            nro: fila.nro, fecha, deEjecucion, mes: fila.mes, departamento: fila.departamento, subestacion: fila.subestacion, ot: fila.ot,
            trafo: r.equipo.matricula, matricula: t.matricula, actasTrafo: cob.actas, actas: c.actas, falta: c.falta,
            nota: c.actas.length
              ? `${trafoEn}, pero a este TPT le falta ${textoFalta(c.falta)} de ese servicio (está en ${c.actas.length === 1 ? 'el acta' : 'las actas'} ${c.actas.join(' · ')}): revise si se quitó por error.`
              : `${trafoEn}, pero este TPT no está en ningún acta de ese servicio: revise si se quitó del acta por error.`
          });
        }
      }
      continue;
    }
    // No está facturada (del todo): el trafo arrastra sus TPT que no estén facturados EN ESE MISMO SERVICIO.
    if (r.equipo.tipo === 'trafo') {
      for (const t of ind.tptsDe.get(r.equipo.matricula) || []) {
        const c = cobertura(t.matricula, cuando);
        if (!c.falta.length) continue;
        fila.tpts.push(t.matricula);
        if (c.actas.length) fila.tptsAMedias.push({ matricula: t.matricula, falta: c.falta });
      }
    }
    const notas = [];
    if (!ejecutada && cob.actas.length) {
      notas.push(`Está en ${cob.actas.length === 1 ? 'el acta' : 'las actas'} ${cob.actas.join(' · ')} sin estar ejecutada: revísela.`);
    } else if (ejecutada && cob.actas.length) {
      notas.push(`Falta ${textoFalta(cob.falta)}; está en ${cob.actas.length === 1 ? 'el acta' : 'las actas'} ${cob.actas.join(' · ')}${notaPrevista}.`);
    }
    // Ejecutada DESPUÉS del servicio de un acta que contiene su fecha prevista: no cuenta, pero se avisa.
    if (ejecutada && cob.despues.length) {
      fila.despues = [...new Set(cob.despues.map((x) => x.nombre))];
      notas.push(notaDespues(cob.despues, fecha));
    }
    if (!fecha) notas.push('Sin fecha de ejecución ni prevista: no se puede saber si está facturada.');
    else if (ejecutada && !deEjecucion) notas.push('Sin fecha de ejecución: se usó la prevista.');
    if (r.como !== 'codigo') notas.push('Equipo reconocido ' + COMO[r.como] + ': confírmelo.');
    fila.nota = notas.join(' ');
    if (!ejecutada) sinEjecutar.push(fila);
    else if (cob.actas.length) aMedias.push(fila);
    else ejecutadasSinFacturar.push(fila);
  }
  // Cada matrícula UNA vez por mes (2.ª revisión de 99 §244): un TPT que tiene su PROPIA ODT en el mismo mes ya tiene su
  // fila (pendiente o facturada): no se arrastra con su trafo (ni cuenta dos veces en el valor estimado) ni sale entre los
  // TPT de trafos facturados.
  const conFila = new Set([...facturadas, ...aMedias, ...ejecutadasSinFacturar, ...sinEjecutar]
    .filter((f) => f.tipoEquipo === 'tpt').map((f) => codigo(f.matricula) + '|' + f.mes));
  const tieneFila = (matricula, mes) => conFila.has(codigo(matricula) + '|' + mes);
  for (const f of [...aMedias, ...ejecutadasSinFacturar, ...sinEjecutar]) {
    const propios = f.tpts.filter((m) => tieneFila(m, f.mes));
    if (!propios.length) continue;
    f.tpts = f.tpts.filter((m) => !propios.includes(m));
    f.tptsAMedias = f.tptsAMedias.filter((t) => !propios.includes(t.matricula));
    f.tptsConFila = propios;
    const n = propios.length === 1;
    f.nota = [f.nota, `${n ? 'El TPT' : 'Los TPT'} ${propios.join(', ')} ${n ? 'tiene su propia ODT este mes: va' : 'tienen su propia ODT este mes: van'} en su fila, no aquí.`].filter(Boolean).join(' ');
  }
  const tptsSueltos = tptsDeFacturadas.filter((t) => !tieneFila(t.matricula, t.mes));
  for (const xs of [ejecutadasSinFacturar, aMedias, sinEjecutar, sinReconocer, facturadas, tptsSueltos]) xs.sort(ordenFilas);
  resumen.fueraPorInventario.sort((a, b) => (a.nro < b.nro ? -1 : a.nro > b.nro ? 1 : 0));
  resumen.otrosEstados =[...otros.entries()].map(([estado, n]) => ({ estado, n })).sort((a, b) => b.n - a.n);
  const bloques = bloquesDe(ejecutadasSinFacturar, precios);
  const bloquesSinEjecutar = bloquesDe(sinEjecutar, precios);
  const porMes = {};
  for (const f of ejecutadasSinFacturar) porMes[f.mes || 'sin fecha'] = (porMes[f.mes || 'sin fecha'] || 0) + 1;
  Object.assign(resumen, {
    facturadas: facturadas.length,
    facturadasPorPrevista: facturadas.filter((f) => f.porPrevista).length,
    aMedias: aMedias.length,
    ejecutadasSinFacturar: ejecutadasSinFacturar.length,
    sinEjecutar: sinEjecutar.length,
    sinEjecutarEnActa: sinEjecutar.filter((f) => f.actas.length).length,
    sinReconocer: sinReconocer.length,
    porMes,
    tptsSinFacturar: ejecutadasSinFacturar.reduce((n, f) => n + f.tpts.length, 0),
    tptsAMedias: aMedias.reduce((n, f) => n + f.tpts.length, 0),
    tptsDeFacturadas: tptsSueltos.length,
    despuesDelServicio: [...ejecutadasSinFacturar, ...aMedias].filter((f) => f.despues.length).length,
    valorEjecutadas: sumaValores(bloques),
    valorSinEjecutar: sumaValores(bloquesSinEjecutar),
    sinCatalogo: valorPorEquipo(precios) == null || !precios.has(ITEMS_ESTIMADO.transporte)
  });
  return { ejecutadasSinFacturar, aMedias, sinEjecutar, sinReconocer, facturadas, tptsDeFacturadas: tptsSueltos, bloques, bloquesSinEjecutar, resumen };
}
