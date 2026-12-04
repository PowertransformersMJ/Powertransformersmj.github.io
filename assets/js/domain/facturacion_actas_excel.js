// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · «Actas y pendientes · UT CIDET-CDM» · las hojas del EXCEL (dominio PURO) (99 §244.8)
// ──────────────────────────────────────────────────────────────────────────────
// Pedido del Ingeniero (99 §244.8): «permíteme poder descargar un excel donde yo pueda apreciar qué se facturó en cada mes
// y qué se encuentra pendiente por facturar UT CIDET CDM». El libro se arma con LO MISMO que muestra la pestaña: las actas
// registradas que leyó (incluidas las anuladas, marcadas) y el cálculo de pendientes vigente (calcularPendientes de
// domain/facturacion_pendientes.js). Los totales del mes salen de agruparPorPeriodo, el mismo que pinta la lista: los
// números del Excel son los de la pantalla.
// Cuatro hojas (aquí solo los DATOS: títulos, anchos, formatos y filas; nada de SheetJS). Cada una con su encabezado en
// la PRIMERA fila (sin títulos encima), los pesos como números con formato de pesos y las fechas como fechas de Excel:
//   · «Resumen»: por PERIODO (del más antiguo al más reciente) las actas vigentes, las CIDET y las CDM por separado (cuántas
//     y cuánto), el total facturado del mes y cuántas hay en cada estado; la fila «Total»; debajo, los pendientes por
//     facturar (ejecutadas sin facturar, por departamento y mes, con su valor estimado; a medias; sin ejecutar; sin
//     reconocer; TPT de trafos ya facturados; facturadas, para control) y, al final, las FUENTES (de cuándo son los datos
//     de ODT, cuándo se leyeron las actas, la versión del inventario y cuándo se armó el Excel). Es un informe: no lleva
//     filtro (filtrar mezclaría sus bloques).
//   · «Actas»: una fila por acta registrada; la anulada dice que no cuenta y su columna «Facturado» queda vacía (así la
//     suma de esa columna es lo facturado).
//   · «Equipos facturados»: una fila por equipo de cada acta VIGENTE, con sus ítems («id×cantidad») y su subtotal (la
//     regla del acta: Math.round(precio × cantidad) por ítem; la suma de un periodo es el total del mes).
//   · «Pendientes»: una fila por ODT de los grupos de la pestaña (columna «Grupo»). El valor estimado de cada fila es el de
//     su equipo y los TPT que arrastra; el transporte (ítem 11, una vez por subestación, departamento y mes, como en el
//     acta) va en la PRIMERA fila de cada subestación del bloque, con una nota: la suma de un bloque es la de la pantalla.
//     Al final, las facturadas por su fecha PREVISTA (la pantalla las pone a la vista para revisarlas): sin valor estimado
//     y con su nota (en qué actas está y por qué hay que revisarla).
// En el repo PÚBLICO no se escribe ningún dato real: departamentos, matrículas, valores y fechas salen de los datos.
// Sin Firebase, sin DOM. Archivo NUEVO a propósito (L-102 / G-006): a sus vecinos ya publicados solo les pide nombres que
// ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import {
  ETIQUETA_ESTADO, ETIQUETA_TIPO, agruparPorPeriodo, codigo, esIso, esPeriodo, subtotalEquipo, textoPeriodo
} from './facturacion_actas.js';
import { ITEMS_ESTIMADO, etiquetaDepartamento, etiquetaZona, preciosDe, textoZonasUt, valorPorEquipo } from './facturacion_pendientes.js';

export const NOMBRE_HOJA_ACTAS = Object.freeze({ resumen: 'Resumen', actas: 'Actas', equipos: 'Equipos facturados', pendientes: 'Pendientes' });
/** Formatos de número de Excel (el código del archivo; Excel muestra el separador de miles según su idioma). */
export const FORMATO_PESOS = '"$ "#,##0';
export const FORMATO_FECHA = 'dd/mm/yyyy';
export const FORMATO_FECHA_HORA = 'dd/mm/yyyy hh:mm';
/** La hora de Colombia (las fechas con hora y el nombre del archivo). */
export const ZONA_HORARIA_ACTAS = 'America/Bogota';
/** El grupo de cada fila de «Pendientes» (los de la pestaña, en singular: cada fila es una ODT). */
export const GRUPOS_PENDIENTES = Object.freeze({
  ejecutadas: 'Ejecutada sin facturar',
  aMedias: 'Facturada a medias',
  sinEjecutar: 'Sin ejecutar (GENERADA)',
  sinReconocer: 'Sin reconocer',
  tptsDeFacturadas: 'TPT de trafo ya facturado',
  porPrevista: 'Facturada por su fecha prevista (revisar)'
});
/** La nota del valor estimado (la misma de la pantalla). */
export const NOTA_ESTIMADO = 'Valor ESTIMADO con el catálogo del contrato: por equipo, los ítems 1 y 2 (laboratorio), el 13 y dos veces el 9 y el 10 (por muestra), y el 11 una vez por subestación, departamento y mes. El valor real es el del acta.';
export const NOTA_SIN_CATALOGO = 'El catálogo del generador no trae todos los ítems del valor estimado (1, 2, 9, 10, 11 y 13): no se muestra el valor.';
export const NOTA_TRANSPORTE = 'El valor estimado de esta fila incluye el transporte de la subestación (ítem 11).';

/** Columnas de «Resumen» (el encabezado de la tabla por periodo, en la fila 1). */
export const COLUMNAS_RESUMEN = Object.freeze([
  { titulo: 'Mes', ancho: 46 },
  { titulo: 'Periodo', ancho: 18 },              // también lleva las fechas con hora de las fuentes (caben 16 caracteres)
  { titulo: 'Actas vigentes', ancho: 15 },
  { titulo: 'Actas CIDET', ancho: 13 },
  { titulo: 'Valor CIDET', ancho: 17, formato: FORMATO_PESOS },
  { titulo: 'Actas CDM', ancho: 12 },
  { titulo: 'Valor CDM', ancho: 17, formato: FORMATO_PESOS },
  { titulo: 'Total facturado', ancho: 18, formato: FORMATO_PESOS },
  { titulo: 'Preparadas', ancho: 12 },
  { titulo: 'Enviadas', ancho: 10 },
  { titulo: 'Aprobadas', ancho: 11 },
  { titulo: 'Anuladas (no suman)', ancho: 20 }
].map(Object.freeze));

/** Columnas de «Actas». */
export const COLUMNAS_ACTAS = Object.freeze([
  { titulo: 'Periodo', ancho: 10 },
  { titulo: 'Mes', ancho: 18 },
  { titulo: 'Acta', ancho: 60 },
  { titulo: 'Tipo', ancho: 28 },
  { titulo: 'Departamento', ancho: 16 },
  { titulo: 'Zona', ancho: 14 },
  { titulo: 'Servicio desde', ancho: 15, formato: FORMATO_FECHA },
  { titulo: 'Servicio hasta', ancho: 15, formato: FORMATO_FECHA },
  { titulo: 'Fecha del acta', ancho: 15, formato: FORMATO_FECHA },
  { titulo: 'Estado', ancho: 11 },
  { titulo: 'Cuenta en el mes', ancho: 17 },
  { titulo: 'Equipos', ancho: 9 },
  { titulo: 'Total del acta', ancho: 17, formato: FORMATO_PESOS },
  { titulo: 'Facturado (sin anuladas)', ancho: 24, formato: FORMATO_PESOS },
  { titulo: 'Registrada por', ancho: 24 },
  { titulo: 'Registrada el', ancho: 17, formato: FORMATO_FECHA_HORA },
  { titulo: 'Último cambio de estado por', ancho: 28 },
  { titulo: 'Último cambio de estado el', ancho: 26, formato: FORMATO_FECHA_HORA }
].map(Object.freeze));

/** Columnas de «Equipos facturados». */
export const COLUMNAS_EQUIPOS = Object.freeze([
  { titulo: 'Periodo', ancho: 10 },
  { titulo: 'Acta', ancho: 60 },
  { titulo: 'Tipo', ancho: 28 },
  { titulo: 'Departamento', ancho: 16 },
  { titulo: 'Matrícula', ancho: 24 },
  { titulo: 'OT', ancho: 12 },
  { titulo: 'Ítems (id×cantidad)', ancho: 30 },
  { titulo: 'Subtotal del equipo', ancho: 20, formato: FORMATO_PESOS }
].map(Object.freeze));

/** Columnas de «Pendientes» (la nota, larga, al final: se ve completa hacia la derecha). */
export const COLUMNAS_PENDIENTES = Object.freeze([
  { titulo: 'Grupo', ancho: 26 },
  { titulo: 'ODT', ancho: 12 },
  { titulo: 'Estado', ancho: 12 },
  { titulo: 'Fecha', ancho: 12, formato: FORMATO_FECHA },
  { titulo: 'Fecha de', ancho: 11 },
  { titulo: 'Mes del servicio', ancho: 16 },
  { titulo: 'Departamento', ancho: 15 },
  { titulo: 'Zona', ancho: 12 },
  { titulo: 'Subestación', ancho: 26 },
  { titulo: 'Matrícula', ancho: 26 },
  { titulo: 'OT', ancho: 12 },
  { titulo: 'TPT sin facturar', ancho: 34 },
  { titulo: 'Valor estimado', ancho: 17, formato: FORMATO_PESOS },
  { titulo: 'Nota', ancho: 100 }
].map(Object.freeze));

// ── Fechas → número de serie de Excel (días desde la fecha base de Excel) ─────────────────────────────────────────
const DIA_MS = 24 * 60 * 60 * 1000;
const BASE_EXCEL = Date.UTC(1899, 11, 30);
const serial = (a, m, d, hh = 0, mi = 0) => (Date.UTC(a, m - 1, d, hh, mi) - BASE_EXCEL) / DIA_MS;
const FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONA_HORARIA_ACTAS, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
/** Milisegundos → {a, m, d, hh, mi} en la hora de Colombia, o null. */
function partesColombia(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  const p = Object.fromEntries(FMT.formatToParts(new Date(ms)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { a: p.year, m: p.month, d: p.day, hh: p.hour % 24, mi: p.minute };
}
/** 'aaaa-mm-dd' → número de serie de Excel (ese día a las 00:00), o null. */
export function serialDeIso(iso) {
  return esIso(iso) ? serial(+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10)) : null;
}
/** Milisegundos → número de serie de Excel con la hora de Colombia (al minuto), o null. */
export function serialDeMs(ms) {
  const p = partesColombia(ms);
  return p ? serial(p.a, p.m, p.d, p.hh, p.mi) : null;
}
const dos = (n) => String(n).padStart(2, '0');
/** Nombre del archivo: Facturacion_UT_CIDET_CDM_<aaaa-mm-dd>.xlsx (fecha de Colombia). */
export function nombreArchivoActas(ahora = new Date()) {
  const p = partesColombia(ahora instanceof Date ? ahora.getTime() : Number(ahora));
  if (!p) return 'Facturacion_UT_CIDET_CDM.xlsx';
  return 'Facturacion_UT_CIDET_CDM_' + p.a + '-' + dos(p.m) + '-' + dos(p.d) + '.xlsx';
}

// ── Ayudas ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const texto = (v) => (v == null ? '' : String(v).trim());
const oNulo = (v) => (v === '' || v == null ? null : v);
const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Una celda con su PROPIO formato (cuando la columna lleva otra cosa en otro bloque de la hoja). null si no hay valor. */
const conFormato = (v, z) => (v == null ? null : { v, z });
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const conMayuscula = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
/** 'aaaa-mm' → «Octubre de <año>»; 'Sin periodo' si no lo es. */
const mesDe = (p) => (esPeriodo(p) ? conMayuscula(textoPeriodo(p)) : 'Sin periodo');
const anulada = (a) => a && a.estado === 'anulada';
const sumaTotales = (xs) => xs.reduce((s, a) => s + (Number.isFinite(a.total) ? a.total : 0), 0);
/** Los grupos por periodo de la pantalla (agruparPorPeriodo), del más antiguo al más reciente; «sin periodo» al final. */
function periodosAscendentes(actas) {
  return agruparPorPeriodo(actas).sort((a, b) => (!a.periodo) - (!b.periodo) || a.periodo.localeCompare(b.periodo));
}
const nombreDe = (p) => (p && typeof p.nombre === 'string' && p.nombre.trim() ? p.nombre.trim() : 'un administrador');

// ── Hoja «Resumen» ─────────────────────────────────────────────────────────────────────────────────────────────────
/** Filas de la tabla por periodo (sin el encabezado) y la fila «Total». */
export function filasPorPeriodo(actas) {
  const filas = [];
  const total = new Array(COLUMNAS_RESUMEN.length).fill(0);
  for (const g of periodosAscendentes(actas)) {
    const vigentes = g.actas.filter((a) => !anulada(a));
    const deTipo = (t) => vigentes.filter((a) => a.tipo === t);
    const enEstado = (e) => g.actas.filter((a) => a.estado === e).length;
    const fila = [mesDe(g.periodo), oNulo(g.periodo), vigentes.length, deTipo('CIDET').length, sumaTotales(deTipo('CIDET')),
      deTipo('CDM').length, sumaTotales(deTipo('CDM')), g.total, enEstado('preparada'), enEstado('enviada'), enEstado('aprobada'), g.anuladas];
    for (let i = 2; i < fila.length; i++) total[i] += fila[i];
    filas.push(fila);
  }
  total[0] = 'Total'; total[1] = null;
  return { filas, total };
}

/**
 * Las ODT que salen porque el inventario del generador de Aceite tiene su equipo en una zona sin UT (99 §244.9), en una
 * frase que dice que son PARTE de «en otras zonas». La misma función, copiada, en la pantalla y en el Excel (G-006).
 */
const textoFueraPorInventario = (xs, enOtras) => {
  const uno = xs.length === 1;
  const n = Math.max(Number(enOtras) || 0, xs.length);
  const inicio = n === xs.length ? (uno ? 'La ODT en otras zonas sale' : `Las ${n} ODT en otras zonas salen`)
    : `De las ${n} ODT en otras zonas, ${uno ? '1 sale' : xs.length + ' salen'}`;
  return inicio + ' por el inventario del generador de Aceite: ' +
    xs.map((x) => `ODT ${x.nro} · ${x.subestacion || 'sin subestación'} · ${x.matricula} (informe: Zona ${etiquetaZona(x.zonaOdt)}; inventario: Zona ${etiquetaZona(x.zonaInventario)})`).join('; ') +
    `. El informe de Afinia ${uno ? 'la pone' : 'las pone'} en una zona de la UT, pero el inventario tiene ${uno ? 'su equipo' : 'sus equipos'} en otra zona, donde la UT no factura; por eso no ${uno ? 'cuenta como pendiente' : 'cuentan como pendientes'}.`;
};
/** Las notas del corte, como las dice la pantalla (cuántas ODT de la UT, fuera de zona, en otros estados, TPT). */
function notasDelCorte(s) {
  const segun = (n, uno, varios) => (n === 1 ? uno : varios);
  const notas = [`${plural(s.enZonas, 'ODT', 'ODT')} de la UT en esas zonas en el corte`];
  if (s.fueraDeZona) notas.push(`${s.fueraDeZona} en otras zonas (${segun(s.fueraDeZona, 'no se factura', 'no se facturan')} con la UT)`);
  for (const o of s.otrosEstados || []) notas.push(`${o.n} en estado ${o.estado} (${segun(o.n, 'no se factura', 'no se facturan')})`);
  if (s.tptsSinFacturar) notas.push(`${plural(s.tptsSinFacturar, 'TPT asociado', 'TPT asociados')} sin facturar en las ejecutadas`);
  const porInventario = Array.isArray(s.fueraPorInventario) ? s.fueraPorInventario : [];
  return 'La UT CIDET-CDM se factura solo en ' + textoZonasUt() + '. Del corte: ' + notas.join(' · ') + '.' +
    (porInventario.length ? ' ' + textoFueraPorInventario(porInventario, s.fueraDeZona) : '');
}

const tptsDe = (filas) => filas.reduce((n, f) => n + (Array.isArray(f.tpts) ? f.tpts.length : 0), 0);

/** El bloque de los pendientes en «Resumen» (columnas: grupo, —, ODT, TPT asociados, valor estimado, nota). */
function filasResumenPendientes(calculo) {
  const filas = [['Pendientes por facturar', null, 'ODT', 'TPT asociados', 'Valor estimado', 'Nota']];
  if (!calculo || !calculo.resumen) {
    filas.push(['No se calcularon los pendientes.', null, null, null, null, 'Hace falta el último corte de ODT, el inventario del generador y las actas registradas.']);
    return filas;
  }
  const s = calculo.resumen;
  const pesos = (v) => conFormato(numero(v), FORMATO_PESOS);
  const sinValor = s.sinCatalogo ? 'Sin valor: al catálogo le faltan ítems.' : '';
  filas.push(['Ejecutadas sin facturar', null, s.ejecutadasSinFacturar, s.tptsSinFacturar, pesos(s.valorEjecutadas),
    sinValor || (s.ejecutadasSinFacturar ? 'Estimado con el catálogo del contrato. Cada ODT, en la hoja «Pendientes».' : '')]);
  for (const b of calculo.bloques || []) {
    const lugar = etiquetaDepartamento(b.departamento) || 'Sin departamento';
    filas.push([`Ejecutadas sin facturar · ${lugar} · ${b.mes ? textoPeriodo(b.mes) : 'sin fecha'}`, oNulo(b.mes), b.filas.length, tptsDe(b.filas), pesos(b.valor), '']);
  }
  filas.push(['Facturadas a medias (les falta un acta)', null, s.aMedias, s.tptsAMedias || 0, null,
    s.aMedias ? 'Sin valor estimado: les falta el acta CIDET o el acta CDM (la hoja «Pendientes» dice cuál); el valor real es el de esa acta.' : '']);
  const enActa = s.sinEjecutarEnActa || 0;
  filas.push(['Sin ejecutar (GENERADA)', null, s.sinEjecutar, tptsDe(calculo.sinEjecutar || []), s.sinEjecutar ? pesos(s.valorSinEjecutar) : null,
    (s.sinEjecutar && sinValor) || (enActa ? `${enActa === 1 ? '1 está en un acta sin estar ejecutada: revísela.' : enActa + ' están en un acta sin estar ejecutadas: revíselas.'}` : '')]);
  filas.push(['Sin reconocer (revisar a mano)', null, s.sinReconocer, null, null,
    s.sinReconocer ? 'No se pudo saber qué equipo es con el texto de la ODT y el inventario del generador.' : '']);
  const tptsFact = calculo.tptsDeFacturadas || [];
  filas.push(['TPT sin facturar de trafos ya facturados', null, new Set(tptsFact.map((t) => t.nro)).size, s.tptsDeFacturadas || 0, null,
    s.tptsDeFacturadas ? 'Su trafo está en el acta CIDET y en el acta CDM de su servicio, pero el TPT no: revise si se quitó por error.' : '']);
  const porPrevista = s.facturadasPorPrevista || 0;
  filas.push(['Facturadas (para control)', null, s.facturadas, null, null,
    porPrevista ? `${porPrevista === 1 ? '1 cuenta' : porPrevista + ' cuentan'} por su fecha prevista: ${porPrevista === 1 ? 'revísela' : 'revíselas'} en la pestaña.` : '']);
  filas.push([s.sinCatalogo ? NOTA_SIN_CATALOGO : NOTA_ESTIMADO]);
  filas.push([notasDelCorte(s)]);
  return filas;
}

/**
 * El bloque de las fuentes en «Resumen» (fuente, fecha o valor, detalle).
 * @param {object} f  {datosOdt, corteGuardadoEnMs, corteGuardadoPor, actasLeidasEnMs, versionInventario}
 */
function filasFuentes(f, actas, ahoraMs) {
  const fecha = (ms) => conFormato(serialDeMs(ms), FORMATO_FECHA_HORA);
  const vigentes = actas.filter((a) => !anulada(a)).length;
  return [
    ['Fuentes', 'Fecha', 'Detalle'],
    ['Datos de ODT del (último corte con la UT)', oNulo(texto(f.datosOdt)), ''],
    ['Corte de ODT guardado', fecha(f.corteGuardadoEnMs), f.corteGuardadoEnMs != null || f.corteGuardadoPor ? 'por ' + nombreDe({ nombre: f.corteGuardadoPor }) : ''],
    ['Actas registradas leídas el', fecha(f.actasLeidasEnMs), `${plural(vigentes, 'vigente', 'vigentes')} · ${plural(actas.length - vigentes, 'anulada', 'anuladas')}`],
    ['Inventario del generador de Aceite', f.versionInventario != null && f.versionInventario !== '' ? 'versión ' + f.versionInventario : null, ''],
    ['Excel armado el', fecha(ahoraMs), 'Con lo que mostraba la pestaña al pulsar «Descargar Excel» (se calcula al momento; no se guarda).']
  ];
}

// ── Hoja «Actas» ───────────────────────────────────────────────────────────────────────────────────────────────────
/** Filas de «Actas» (sin el encabezado): una por acta registrada, en el orden de la pantalla dentro de cada periodo. */
export function filasActas(actas) {
  const filas = [];
  for (const g of periodosAscendentes(actas)) {
    for (const a of g.actas) {
      const anul = anulada(a);
      const cambio = numero(a.estadoEnMs) != null && a.estadoEnMs !== a.cargadoEnMs;
      filas.push([
        oNulo(g.periodo), mesDe(g.periodo), oNulo(texto(a.nombre)), ETIQUETA_TIPO[a.tipo] || oNulo(texto(a.tipo)),
        oNulo(etiquetaDepartamento(a.departamento)), oNulo(etiquetaZona(a.zona)),
        serialDeIso(a.servicioDesde), serialDeIso(a.servicioHasta), serialDeIso(a.fechaActa),
        ETIQUETA_ESTADO[a.estado] || 'Estado desconocido', anul ? 'No: anulada' : 'Sí',
        Array.isArray(a.equipos) ? a.equipos.length : 0, numero(a.total), anul ? null : numero(a.total),
        nombreDe(a.cargadoPor), serialDeMs(a.cargadoEnMs),
        cambio ? nombreDe(a.estadoPor) : null, cambio ? serialDeMs(a.estadoEnMs) : null
      ]);
    }
  }
  return filas;
}

// ── Hoja «Equipos facturados» ──────────────────────────────────────────────────────────────────────────────────────
/** Los ítems de un equipo como texto: «1×1, 2×1, 13×1». */
export const textoItems = (e) => (Array.isArray(e && e.items) ? e.items.map((i) => `${i.id}×${i.cantidad}`).join(', ') : '');
/** Filas de «Equipos facturados» (sin el encabezado): una por equipo de cada acta VIGENTE. */
export function filasEquipos(actas) {
  const filas = [];
  for (const g of periodosAscendentes(actas)) {
    for (const a of g.actas) {
      if (anulada(a)) continue;
      for (const e of Array.isArray(a.equipos) ? a.equipos : []) {
        filas.push([oNulo(g.periodo), oNulo(texto(a.nombre)), ETIQUETA_TIPO[a.tipo] || oNulo(texto(a.tipo)), oNulo(etiquetaDepartamento(a.departamento)),
          oNulo(texto(e && e.matricula)), oNulo(texto(e && e.ot)), oNulo(textoItems(e)), subtotalEquipo(e)]);
      }
    }
  }
  return filas;
}

// ── Hoja «Pendientes» ──────────────────────────────────────────────────────────────────────────────────────────────
/**
 * El valor estimado de cada fila de unos bloques (departamento × mes): su equipo y los TPT que arrastra; el transporte
 * (ítem 11) en la PRIMERA fila de cada subestación del bloque. Así la suma de un bloque es valorDeBloque (la pantalla).
 * @returns {Map<object, {valor:number, conTransporte:boolean}>}  vacío si al catálogo le faltan ítems
 */
export function valoresPorFila(bloques, precios) {
  const m = new Map();
  const porEquipo = valorPorEquipo(precios);
  if (porEquipo == null || !precios.has(ITEMS_ESTIMADO.transporte)) return m;
  const transporte = Math.round(precios.get(ITEMS_ESTIMADO.transporte));
  for (const b of bloques || []) {
    const vistas = new Set();
    for (const f of b.filas) {
      const k = codigo(f.departamento) + '|' + codigo(f.subestacion);
      const primera = !vistas.has(k);
      vistas.add(k);
      m.set(f, { valor: (1 + (f.tpts ? f.tpts.length : 0)) * porEquipo + (primera ? transporte : 0), conTransporte: primera });
    }
  }
  return m;
}
/** Los TPT sin facturar de una fila, como la pantalla: «TPTX, TPTY (falta el acta CDM)». */
function textoTpts(f) {
  return (f.tpts || []).map((m) => {
    const am = (f.tptsAMedias || []).find((t) => t.matricula === m);
    return m + (am ? ` (falta el acta ${am.falta.join(' y el acta ')})` : '');
  }).join(', ');
}
const tipoDeFecha = (f) => (f.fecha ? (f.deEjecucion ? 'Ejecución' : 'Prevista') : null);
/** Una fila de ODT de los grupos de la pantalla. */
function filaOdt(grupo, f, v) {
  const nota = [texto(f.nota), v && v.conTransporte ? NOTA_TRANSPORTE : ''].filter(Boolean).join(' ');
  const deTexto = grupo === GRUPOS_PENDIENTES.sinReconocer && texto(f.equipoOdt) ? `Equipo en la ODT: «${texto(f.equipoOdt)}». ` : '';
  return [grupo, oNulo(texto(f.nro)), oNulo(texto(f.estado)), serialDeIso(f.fecha), tipoDeFecha(f), oNulo(texto(f.mes)),
    oNulo(etiquetaDepartamento(f.departamento)), oNulo(etiquetaZona(f.zona)), oNulo(texto(f.subestacion) || texto(f.subestacionOdt)),
    oNulo(texto(f.matricula) ? texto(f.matricula) + (f.tipoEquipo === 'tpt' ? ' (TPT)' : '') : ''), oNulo(texto(f.ot)), oNulo(textoTpts(f)),
    v ? v.valor : null, oNulo(deTexto + nota)];
}
/** Una fila de «TPT sin facturar de trafos ya facturados»: la ODT y la matrícula son las del TRAFO; el TPT, en su columna. */
function filaTptDeFacturada(t) {
  const tpt = texto(t.matricula) + (Array.isArray(t.falta) && t.falta.length && Array.isArray(t.actas) && t.actas.length ? ` (falta el acta ${t.falta.join(' y el acta ')})` : '');
  return [GRUPOS_PENDIENTES.tptsDeFacturadas, oNulo(texto(t.nro)), null, serialDeIso(t.fecha), tipoDeFecha(t), oNulo(texto(t.mes)),
    oNulo(etiquetaDepartamento(t.departamento)), null, oNulo(texto(t.subestacion)), oNulo(texto(t.trafo)), oNulo(texto(t.ot)), oNulo(tpt),
    null, oNulo(texto(t.nota))];
}
/**
 * Filas de «Pendientes» (sin el encabezado), en el orden de la pantalla: ejecutadas sin facturar (por departamento y mes),
 * a medias, sin ejecutar, sin reconocer, TPT de trafos ya facturados y, al final, las facturadas por su fecha prevista
 * (a la vista en la pantalla para revisarlas; sin valor estimado: ya están en un acta).
 */
export function filasPendientes(calculo, precios) {
  if (!calculo) return [];
  const valores = new Map([...valoresPorFila(calculo.bloques, precios), ...valoresPorFila(calculo.bloquesSinEjecutar, precios)]);
  const G = GRUPOS_PENDIENTES;
  return [
    ...(calculo.bloques || []).flatMap((b) => b.filas.map((f) => filaOdt(G.ejecutadas, f, valores.get(f)))),
    ...(calculo.aMedias || []).map((f) => filaOdt(G.aMedias, f, null)),
    ...(calculo.sinEjecutar || []).map((f) => filaOdt(G.sinEjecutar, f, valores.get(f))),
    ...(calculo.sinReconocer || []).map((f) => filaOdt(G.sinReconocer, f, null)),
    ...(calculo.tptsDeFacturadas || []).map(filaTptDeFacturada),
    ...(calculo.facturadas || []).filter((f) => f.porPrevista).map((f) => filaOdt(G.porPrevista, f, null))
  ];
}

// ── El libro ───────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Las cuatro hojas del libro, listas para SheetJS: [{nombre, columnas, filas, filtro}] con el ENCABEZADO en la primera
 * fila. Una celda es un valor (texto, número o null = vacía) o {v, z} (un número con su propio formato).
 * @param {object} p
 * @param {object[]} p.actas       las actas registradas que muestra la pestaña (también las anuladas)
 * @param {object}   p.calculo     el resultado de calcularPendientes que muestra la pestaña
 * @param {object}   [p.inventario] `datos` del generador de Aceite (de su catálogo sale el valor estimado por fila)
 * @param {object}   [p.fuentes]   {datosOdt, corteGuardadoEnMs, corteGuardadoPor, actasLeidasEnMs, versionInventario}
 * @param {number}   [p.ahoraMs]   cuándo se arma (para «Excel armado el»)
 * @returns {{hojas:Array<{nombre:string, columnas:Array, filas:Array<Array>, filtro:boolean}>, cifras:object}}
 */
export function armarHojasActas({ actas, calculo, inventario, fuentes = {}, ahoraMs = Date.now() } = {}) {
  const lista = (actas || []).filter(Boolean);
  const precios = preciosDe(inventario && inventario.catalogo);
  const porPeriodo = filasPorPeriodo(lista);
  const resumen = [COLUMNAS_RESUMEN.map((c) => c.titulo), ...porPeriodo.filas, porPeriodo.total, [],
    ...filasResumenPendientes(calculo), [], ...filasFuentes(fuentes || {}, lista, ahoraMs)];
  const actasF = filasActas(lista);
  const equiposF = filasEquipos(lista);
  const pendF = filasPendientes(calculo, precios);
  const cuenta = (g) => pendF.filter((f) => f[0] === g).length;
  return {
    hojas: [
      { nombre: NOMBRE_HOJA_ACTAS.resumen, columnas: COLUMNAS_RESUMEN, filas: resumen, filtro: false },
      { nombre: NOMBRE_HOJA_ACTAS.actas, columnas: COLUMNAS_ACTAS, filas: [COLUMNAS_ACTAS.map((c) => c.titulo), ...actasF], filtro: true },
      { nombre: NOMBRE_HOJA_ACTAS.equipos, columnas: COLUMNAS_EQUIPOS, filas: [COLUMNAS_EQUIPOS.map((c) => c.titulo), ...equiposF], filtro: true },
      { nombre: NOMBRE_HOJA_ACTAS.pendientes, columnas: COLUMNAS_PENDIENTES, filas: [COLUMNAS_PENDIENTES.map((c) => c.titulo), ...pendF], filtro: true }
    ],
    cifras: {
      actas: lista.length,
      vigentes: lista.filter((a) => !anulada(a)).length,
      anuladas: lista.filter(anulada).length,
      periodos: porPeriodo.filas.map((f) => ({ periodo: f[1] || '', vigentes: f[2], cidet: f[3], cdm: f[5], total: f[7] })),
      totalFacturado: porPeriodo.total[7],
      equiposFacturados: equiposF.length,
      filasPendientes: pendF.length,
      pendientes: Object.fromEntries(Object.entries(GRUPOS_PENDIENTES).map(([k, g]) => [k, cuenta(g)]))
    }
  };
}
