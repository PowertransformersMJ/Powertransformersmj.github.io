// ══════════════════════════════════════════════════════════════════════════════
// SGM · TRANSPOWER — FACTURACIÓN · «Descargar Excel» con los pendientes del INVENTARIO y las ACTAS (dominio PURO) (99 §244.10)
// ──────────────────────────────────────────────────────────────────────────────
// El libro de 99 §244.8 («permíteme poder descargar un excel donde yo pueda apreciar qué se facturó en cada mes y qué se
// encuentra pendiente por facturar UT CIDET CDM»), coherente con 99 §244.10 («no mezcles el modulo de ODT con la
// facturacion»): lo FACTURADO son las actas enviadas o aprobadas; lo preparado sin enviar va aparte; los pendientes son
// los equipos del inventario del generador de Aceite (calcularPendientesInventario, domain/facturacion_pendientes_inventario.js),
// no las ODT. Se arma con LO MISMO que muestra la pestaña: los números del Excel son los de la pantalla.
// Cinco hojas (aquí solo los DATOS: títulos, anchos, formatos y filas; nada de SheetJS), cada una con su encabezado en la
// PRIMERA fila, los pesos como números con formato de pesos y las fechas como fechas de Excel:
//   · «Resumen»: por PERIODO (del más antiguo al más reciente) las actas vigentes y su total (facturado + preparado), lo
//     FACTURADO (CIDET y CDM enviadas o aprobadas, cuántas y cuánto, y el total facturado), lo PREPARADO sin enviar
//     (cuántas y cuánto: la pantalla dice estas dos cifras en la cabecera de cada mes, con sumasPorEstado) y cuántas hay
//     en cada estado; la fila «Total»; debajo, los equipos de la UT por grupo (facturados, a medias con el valor real de
//     la parte que está sin enviar, en acta preparada con su valor real, sin acta con su valor estimado, por
//     departamento y zona —el mismo orden de la pantalla: textoLugar— y en actas fuera del inventario), las notas y, al
//     final, las FUENTES (cuándo se leyeron las actas, la versión del inventario y cuándo se armó el Excel). Sin filtro.
//   · «Actas»: una fila por acta registrada; dice si cuenta como facturada, preparada o anulada, y su total va en la
//     columna que le toca («Facturado» o «Preparado»): la suma de cada columna es la de «Resumen».
//   · «Equipos en actas facturadas»: una fila por equipo y por acta ENVIADA o APROBADA, con sus ítems y su subtotal (la
//     regla del acta); la suma de un periodo es lo facturado ese mes. Tiene MÁS filas que equipos facturados: cada equipo
//     sale una vez en su acta CIDET y otra en su acta CDM, y también sale la parte enviada de los equipos «A medias»
//     (revisión de 99 §244.10: el aviso decía «66 equipos facturados» y la pantalla, 33). «Resumen» lo explica.
//   · «Equipos en actas preparadas»: lo mismo para las actas vigentes sin enviar.
//   · «Pendientes»: una fila por EQUIPO, con la columna «Grupo» (a medias, en acta preparada, sin acta, en actas fuera del
//     inventario): zona, departamento, subestación, matrícula, tipo, OT del inventario, actas, valor (real o estimado) y
//     nota. El transporte del valor estimado va en la primera fila de cada subestación del bloque, con su nota.
// El cálculo debe traer su MARCA (MARCA_PENDIENTES_INVENTARIO): si no (un cálculo de otra versión, por el caché de 10
// minutos), no se arma nada y el error lo dice. En el repo PÚBLICO no se escribe ningún dato real. Sin Firebase, sin DOM.
// No importa NADA del Excel de 99 §244.8 (domain/facturacion_actas_excel.js importa el cálculo con ODT, y con él el módulo
// de ODT): los formatos, las fechas de Excel, el nombre del archivo y los ítems son una COPIA a propósito de los de ese
// archivo (que no se toca: nada se borra), y tests/facturacion_actas_excel_inventario.test.js fija que dan lo mismo.
// Archivo NUEVO a propósito (L-102 / G-006): a sus vecinos ya publicados solo les pide nombres que ya exportaban.
// ══════════════════════════════════════════════════════════════════════════════

import { ETIQUETA_ESTADO, ETIQUETA_TIPO, agruparPorPeriodo, esIso, esPeriodo, formatoCOP, subtotalEquipo, textoPeriodo } from './facturacion_actas.js';
import { etiquetaDepartamento, etiquetaZona, textoLugar, textoZonasUt } from './facturacion_zonas_ut.js';
import {
  ESTADOS_FACTURADO, ETIQUETA_TIPO_EQUIPO, GRUPOS_INVENTARIO, MARCA_PENDIENTES_INVENTARIO, NOTA_SIN_CATALOGO_INVENTARIO, NOTA_UNIVERSO_VACIO, NOTA_VALORES,
  sumasPorEstado
} from './facturacion_pendientes_inventario.js';

export const NOMBRE_HOJA_INVENTARIO = Object.freeze({
  resumen: 'Resumen', actas: 'Actas', facturados: 'Equipos en actas facturadas', preparados: 'Equipos en actas preparadas', pendientes: 'Pendientes'
});
/** El error cuando el cálculo no es de esta versión (no se arma nada). */
export const MSG_CALCULO_OTRA_VERSION = 'los pendientes de la pestaña son de otra versión de la página; recárguela';
/** Por qué las hojas de equipos en actas tienen más filas que equipos (revisión de 99 §244.10). */
export const NOTA_FILAS_POR_ACTA = `Las hojas «${NOMBRE_HOJA_INVENTARIO.facturados}» y «${NOMBRE_HOJA_INVENTARIO.preparados}» llevan una fila por equipo y POR ACTA: un equipo sale una vez en su acta CIDET y otra en su acta CDM, por eso tienen más filas que equipos. «${NOMBRE_HOJA_INVENTARIO.facturados}» también trae la parte enviada de los equipos «A medias». Los equipos, uno por uno, son los de arriba.`;

// ── Formatos y fechas de Excel (COPIA de domain/facturacion_actas_excel.js, 99 §244.8; la prueba fija que dan lo mismo) ──
/** Formatos de número de Excel: pesos sin decimales, fecha y fecha con hora. */
export const FORMATO_PESOS = '"$ "#,##0';
export const FORMATO_FECHA = 'dd/mm/yyyy';
export const FORMATO_FECHA_HORA = 'dd/mm/yyyy hh:mm';
const ZONA_HORARIA_ACTAS = 'America/Bogota';
export const NOTA_TRANSPORTE = 'El valor estimado de esta fila incluye el transporte de la subestación (ítem 11).';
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
/** Los ítems de un equipo del acta: «1×1, 2×1, 13×1». */
export const textoItems = (e) => (Array.isArray(e && e.items) ? e.items.map((i) => `${i.id}×${i.cantidad}`).join(', ') : '');

/** Columnas de «Resumen» (el encabezado de la tabla por periodo, en la fila 1). */
export const COLUMNAS_RESUMEN_INVENTARIO = Object.freeze([
  { titulo: 'Mes', ancho: 46 },
  { titulo: 'Periodo', ancho: 18 },                 // también: «Valor» real o estimado, y las fechas de las fuentes
  { titulo: 'Actas vigentes', ancho: 15 },          // también: cuántos equipos
  { titulo: 'Total vigentes', ancho: 17, formato: FORMATO_PESOS },   // facturado + preparado; también: el valor de cada grupo
  { titulo: 'Actas CIDET facturadas', ancho: 22 },  // también: cuántos trafos
  { titulo: 'Actas CDM facturadas', ancho: 20 },    // también: cuántos TPT
  { titulo: 'Valor CIDET facturado', ancho: 21, formato: FORMATO_PESOS },
  { titulo: 'Valor CDM facturado', ancho: 19, formato: FORMATO_PESOS },
  { titulo: 'Total facturado', ancho: 17, formato: FORMATO_PESOS },
  { titulo: 'Actas preparadas (sin enviar)', ancho: 28 },
  { titulo: 'Valor preparado (sin enviar)', ancho: 27, formato: FORMATO_PESOS },
  { titulo: 'Enviadas', ancho: 10 },
  { titulo: 'Aprobadas', ancho: 11 },
  { titulo: 'Anuladas (no suman)', ancho: 20 }
].map(Object.freeze));

/** Columnas de «Actas». */
export const COLUMNAS_ACTAS_INVENTARIO = Object.freeze([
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
  { titulo: 'Cuenta como', ancho: 22 },
  { titulo: 'Equipos', ancho: 9 },
  { titulo: 'Total del acta', ancho: 17, formato: FORMATO_PESOS },
  { titulo: 'Facturado (enviada o aprobada)', ancho: 29, formato: FORMATO_PESOS },
  { titulo: 'Preparado (sin enviar)', ancho: 22, formato: FORMATO_PESOS },
  { titulo: 'Registrada por', ancho: 24 },
  { titulo: 'Registrada el', ancho: 17, formato: FORMATO_FECHA_HORA },
  { titulo: 'Último cambio de estado por', ancho: 28 },
  { titulo: 'Último cambio de estado el', ancho: 26, formato: FORMATO_FECHA_HORA }
].map(Object.freeze));

/** Columnas de «Equipos en actas facturadas» y de «Equipos en actas preparadas». */
export const COLUMNAS_EQUIPOS_INVENTARIO = Object.freeze([
  { titulo: 'Periodo', ancho: 10 },
  { titulo: 'Acta', ancho: 60 },
  { titulo: 'Tipo', ancho: 28 },
  { titulo: 'Estado', ancho: 11 },
  { titulo: 'Departamento', ancho: 16 },
  { titulo: 'Matrícula', ancho: 24 },
  { titulo: 'OT', ancho: 14 },
  { titulo: 'Ítems (id×cantidad)', ancho: 30 },
  { titulo: 'Subtotal del equipo', ancho: 20, formato: FORMATO_PESOS }
].map(Object.freeze));

/** Columnas de «Pendientes» (una fila por equipo; la nota, larga, al final). */
export const COLUMNAS_PENDIENTES_INVENTARIO = Object.freeze([
  { titulo: 'Grupo', ancho: 28 },
  { titulo: 'Zona', ancho: 12 },
  { titulo: 'Departamento', ancho: 15 },
  { titulo: 'Subestación', ancho: 26 },
  { titulo: 'Matrícula', ancho: 24 },
  { titulo: 'Tipo', ancho: 8 },
  { titulo: 'Trafo del TPT', ancho: 24 },
  { titulo: 'OT (inventario)', ancho: 16 },
  { titulo: 'Actas', ancho: 70 },
  { titulo: 'Valor', ancho: 17, formato: FORMATO_PESOS },
  { titulo: 'Valor es', ancho: 10 },
  { titulo: 'Nota', ancho: 100 }
].map(Object.freeze));

// ── Ayudas ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const texto = (v) => (v == null ? '' : String(v).trim());
const oNulo = (v) => (v === '' || v == null ? null : v);
const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Una celda con su PROPIO formato (cuando la columna lleva otra cosa en otro bloque de la hoja). null si no hay valor. */
const conFormato = (v, z) => (v == null ? null : { v, z });
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const conMayuscula = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
const mesDe = (p) => (esPeriodo(p) ? conMayuscula(textoPeriodo(p)) : 'Sin periodo');
const anulada = (a) => a && a.estado === 'anulada';
/** ¿Cuenta como FACTURADA? (enviada o aprobada). */
const facturada = (a) => !!a && ESTADOS_FACTURADO.includes(a.estado);
/** ¿Vigente y SIN ENVIAR? (preparada; o un estado que no es ninguno de los conocidos: tampoco es facturada). */
const sinEnviar = (a) => !!a && !anulada(a) && !facturada(a);
const totalDe = (a) => (Number.isFinite(a.total) ? a.total : 0);
const suma = (xs) => xs.reduce((s, a) => s + totalDe(a), 0);
const nombreDe = (p) => (p && typeof p.nombre === 'string' && p.nombre.trim() ? p.nombre.trim() : 'un administrador');
/** Los grupos por periodo de la pantalla (agruparPorPeriodo), del más antiguo al más reciente; «sin periodo» al final. */
const periodosAscendentes = (actas) => agruparPorPeriodo(actas).sort((a, b) => (!a.periodo) - (!b.periodo) || a.periodo.localeCompare(b.periodo));
/** «<Departamento> · Zona <Zona>»: el mismo orden de la pantalla. */
const lugar = (b) => textoLugar(b.departamento, b.zona);

// ── Hoja «Resumen» ─────────────────────────────────────────────────────────────────────────────────────────────────
/** Filas de la tabla por periodo (sin el encabezado) y la fila «Total». */
export function filasPorPeriodoInventario(actas) {
  const filas = [];
  const total = new Array(COLUMNAS_RESUMEN_INVENTARIO.length).fill(0);
  for (const g of periodosAscendentes(actas)) {
    const vigentes = g.actas.filter((a) => !anulada(a));
    const fact = (t) => vigentes.filter((a) => facturada(a) && a.tipo === t);
    const s = sumasPorEstado(g.actas);          // lo mismo que dice la pantalla en la cabecera del mes
    const enEstado = (e) => g.actas.filter((a) => a.estado === e).length;
    const fila = [mesDe(g.periodo), oNulo(g.periodo), vigentes.length, g.total, fact('CIDET').length, fact('CDM').length,
      suma(fact('CIDET')), suma(fact('CDM')), s.facturado, s.actasSinEnviar, s.preparado,
      enEstado('enviada'), enEstado('aprobada'), g.anuladas];
    for (let i = 2; i < fila.length; i++) total[i] += fila[i];
    filas.push(fila);
  }
  total[0] = 'Total'; total[1] = null;
  return { filas, total };
}

/** El bloque de los equipos de la UT en «Resumen» (grupo, valor es, equipos, valor, trafos, TPT, nota). */
function filasResumenEquipos(calculo) {
  const s = calculo.resumen;
  const pesos = (v) => conFormato(numero(v), FORMATO_PESOS);
  const cuentaTipo = (b, t) => b.filas.filter((f) => f.tipo === t).length;
  const filas = [['Equipos de la UT en el inventario', 'Valor es', 'Equipos', 'Valor', 'Trafos', 'TPT', 'Nota']];
  filas.push(['Facturados (acta CIDET y acta CDM enviadas o aprobadas)', null, s.facturados.total, null, s.facturados.trafos, s.facturados.tpts,
    s.facturadosConActaSinEnviar ? `${plural(s.facturadosConActaSinEnviar, 'está', 'están')} también en un acta sin enviar: ${s.facturadosConActaSinEnviar === 1 ? 'revísela' : 'revíselas'} antes de enviarla (se cobraría dos veces).` : '']);
  filas.push(['A medias (les falta el acta del otro tipo, enviada)', s.aMedias.valor ? 'Real' : null, s.aMedias.total, s.aMedias.valor ? pesos(s.aMedias.valor) : null, s.aMedias.trafos, s.aMedias.tpts,
    s.aMedias.total ? 'La hoja «Pendientes» dice qué acta falta. El valor es el real de la parte que falta, si está en un acta sin enviar (como en la pantalla).' : '']);
  filas.push(['En acta preparada (sin enviar)', 'Real', s.preparada.total, pesos(s.preparada.valor), s.preparada.trafos, s.preparada.tpts,
    s.preparada.total ? 'Valor real: la suma de los ítems de cada equipo en su acta. Cada equipo, en la hoja «Pendientes».' : '']);
  for (const b of calculo.bloquesPreparada) filas.push([`En acta preparada · ${lugar(b)}`, 'Real', b.filas.length, pesos(b.valor), cuentaTipo(b, 'trafo'), cuentaTipo(b, 'tpt'), '']);
  const transportes = s.sinActa.transportesYaEnActa && s.sinActa.valorTransportesYaEnActa != null
    ? ` Incluye ${plural(s.sinActa.transportesYaEnActa, 'transporte', 'transportes')} (${formatoCOP(s.sinActa.valorTransportesYaEnActa)}) de subestaciones donde el transporte ya está en otra acta: si van en la misma visita, el estimado baja eso. La hoja «Pendientes» dice cuáles.`
    : '';
  filas.push(['Sin acta', s.sinCatalogo ? null : 'Estimado', s.sinActa.total, pesos(s.sinActa.valor), s.sinActa.trafos, s.sinActa.tpts,
    s.sinCatalogo ? 'Sin valor: al catálogo le faltan ítems.' : (s.sinActa.total ? 'Estimado con el catálogo del contrato. Cada equipo, en la hoja «Pendientes».' + transportes : '')]);
  for (const b of calculo.bloquesSinActa) filas.push([`Sin acta · ${lugar(b)}`, s.sinCatalogo ? null : 'Estimado', b.filas.length, pesos(b.valor), cuentaTipo(b, 'trafo'), cuentaTipo(b, 'tpt'), '']);
  filas.push(['En actas, fuera del inventario de la UT (revisar a mano)', s.enActasFuera.total ? 'Real' : null, s.enActasFuera.total, s.enActasFuera.total ? pesos(s.enActasFuera.valor) : null, null, null,
    s.enActasFuera.total ? 'Están en un acta vigente, pero el inventario no los tiene en las zonas de la UT (o no los tiene): la hoja «Pendientes» dice por qué.' : '']);
  filas.push(['Total de equipos de la UT en el inventario', null, s.universo.total, null, s.universo.trafos, s.universo.tpts, '']);
  if (!s.universo.total) filas.push([NOTA_UNIVERSO_VACIO]);
  if (s.enVariasActasDelMismoTipo) {
    filas.push([`${plural(s.enVariasActasDelMismoTipo, 'equipo de la UT está', 'equipos de la UT están')} en más de un acta del mismo tipo (CIDET o CDM): se cobraría dos veces. La nota de cada uno (en «Pendientes», o en la pestaña si ya está facturado) dice en cuáles.`]);
  }
  filas.push([s.sinCatalogo ? NOTA_SIN_CATALOGO_INVENTARIO : NOTA_VALORES]);
  const fuera = s.inventarioFuera.total;
  const sinTrafo = s.inventarioFuera.tptSinTrafo;
  filas.push(['La UT CIDET-CDM se factura solo en ' + textoZonasUt() + '. '
    + (fuera ? `${plural(fuera, 'equipo del inventario está', 'equipos del inventario están')} fuera de esas zonas (sin zona o en una zona donde la UT no factura): no se cuentan.` : 'Todos los equipos del inventario están en esas zonas.')
    + (sinTrafo ? ` De ellos, ${plural(sinTrafo, 'es un TPT cuyo trafo no está', 'son TPT cuyo trafo no está')} entre los trafos del inventario: no se sabe su zona.` : '')]);
  filas.push([NOTA_FILAS_POR_ACTA]);
  return filas;
}

/** El bloque de las fuentes en «Resumen» (fuente, fecha o valor, detalle). Nada de ODT. */
function filasFuentes(f, actas, ahoraMs) {
  const fecha = (ms) => conFormato(serialDeMs(ms), FORMATO_FECHA_HORA);
  const vigentes = actas.filter((a) => !anulada(a)).length;
  return [
    ['Fuentes', 'Fecha', 'Detalle'],
    ['Actas registradas leídas el', fecha(f.actasLeidasEnMs), `${plural(actas.length, 'acta registrada', 'actas registradas')} · ${plural(vigentes, 'vigente', 'vigentes')} · ${plural(actas.length - vigentes, 'anulada', 'anuladas')}`],
    ['Inventario del generador de Aceite', f.versionInventario != null && f.versionInventario !== '' ? 'versión ' + f.versionInventario : null, ''],
    ['Excel armado el', fecha(ahoraMs), 'Con lo que mostraba la pestaña al pulsar «Descargar Excel» (se calcula al momento; no se guarda).']
  ];
}

// ── Hoja «Actas» ───────────────────────────────────────────────────────────────────────────────────────────────────
const cuentaComo = (a) => (anulada(a) ? 'No: anulada' : facturada(a) ? 'Facturada' : 'Preparada (sin enviar)');
/** Filas de «Actas» (sin el encabezado): una por acta registrada, en el orden de la pantalla dentro de cada periodo. */
export function filasActasInventario(actas) {
  const filas = [];
  for (const g of periodosAscendentes(actas)) {
    for (const a of g.actas) {
      const cambio = numero(a.estadoEnMs) != null && a.estadoEnMs !== a.cargadoEnMs;
      filas.push([
        oNulo(g.periodo), mesDe(g.periodo), oNulo(texto(a.nombre)), ETIQUETA_TIPO[a.tipo] || oNulo(texto(a.tipo)),
        oNulo(etiquetaDepartamento(a.departamento)), oNulo(etiquetaZona(a.zona)),
        serialDeIso(a.servicioDesde), serialDeIso(a.servicioHasta), serialDeIso(a.fechaActa),
        ETIQUETA_ESTADO[a.estado] || 'Estado desconocido', cuentaComo(a),
        Array.isArray(a.equipos) ? a.equipos.length : 0, numero(a.total),
        facturada(a) ? numero(a.total) : null, sinEnviar(a) ? numero(a.total) : null,
        nombreDe(a.cargadoPor), serialDeMs(a.cargadoEnMs),
        cambio ? nombreDe(a.estadoPor) : null, cambio ? serialDeMs(a.estadoEnMs) : null
      ]);
    }
  }
  return filas;
}

// ── Hojas «Equipos en actas facturadas» y «Equipos en actas preparadas» ────────────────────────────────────────────
/** Filas (sin el encabezado): una por equipo de cada acta que cumple `cual` (facturada o sin enviar). */
export function filasEquiposDe(actas, cual) {
  const filas = [];
  for (const g of periodosAscendentes(actas)) {
    for (const a of g.actas) {
      if (!cual(a)) continue;
      for (const e of Array.isArray(a.equipos) ? a.equipos : []) {
        filas.push([oNulo(g.periodo), oNulo(texto(a.nombre)), ETIQUETA_TIPO[a.tipo] || oNulo(texto(a.tipo)), ETIQUETA_ESTADO[a.estado] || 'Estado desconocido',
          oNulo(etiquetaDepartamento(a.departamento)), oNulo(texto(e && e.matricula)), oNulo(texto(e && e.ot)), oNulo(textoItems(e)), subtotalEquipo(e)]);
      }
    }
  }
  return filas;
}

// ── Hoja «Pendientes» ──────────────────────────────────────────────────────────────────────────────────────────────
const textoActas = (f) => [...new Set((f.actas || []).map((x) => `${x.nombre} (${ETIQUETA_ESTADO[x.estado] || 'estado desconocido'})`))].join(' · ');
/** Una fila por equipo. */
function filaEquipo(f) {
  const nota = [f.conTransporte ? NOTA_TRANSPORTE : '', texto(f.nota)].filter(Boolean).join(' ');
  return [f.grupo, oNulo(etiquetaZona(f.zona)), oNulo(etiquetaDepartamento(f.departamento)), oNulo(texto(f.subestacion)), oNulo(texto(f.matricula)),
    ETIQUETA_TIPO_EQUIPO[f.tipo] || null, f.tipo === 'tpt' ? oNulo(texto(f.trafo)) : null, oNulo(texto(f.ot)), oNulo(textoActas(f)),
    numero(f.valor), f.tipoValor === 'real' ? 'Real' : f.tipoValor === 'estimado' ? 'Estimado' : null, oNulo(nota)];
}
/** Filas de «Pendientes» (sin el encabezado): a medias, en acta preparada y sin acta (por bloques), en actas fuera. */
export function filasPendientesInventario(calculo) {
  return [
    ...calculo.aMedias.map(filaEquipo),
    ...calculo.bloquesPreparada.flatMap((b) => b.filas.map(filaEquipo)),
    ...calculo.bloquesSinActa.flatMap((b) => b.filas.map(filaEquipo)),
    ...calculo.enActasFuera.map(filaEquipo)
  ];
}

// ── El libro ───────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Las cinco hojas del libro, listas para SheetJS: [{nombre, columnas, filas, filtro}] con el ENCABEZADO en la primera
 * fila. Una celda es un valor (texto, número o null = vacía) o {v, z} (un número con su propio formato).
 * Las cifras para el aviso de la pestaña: los EQUIPOS son los de la pantalla (cada uno una vez); las FILAS, las de las hojas.
 * @param {object} p
 * @param {object[]} p.actas    las actas registradas que muestra la pestaña (también las anuladas)
 * @param {object}   p.calculo  el de calcularPendientesInventario que muestra la pestaña (con su marca)
 * @param {object}   [p.fuentes] {actasLeidasEnMs, versionInventario}
 * @param {number}   [p.ahoraMs] cuándo se arma (para «Excel armado el»)
 * @returns {{hojas:Array<{nombre:string, columnas:Array, filas:Array<Array>, filtro:boolean}>, cifras:object}}
 * @throws {Error} si el cálculo no trae la marca de esta versión (no se arma nada a medias)
 */
export function armarHojasInventario({ actas, calculo, fuentes = {}, ahoraMs = Date.now() } = {}) {
  if (!calculo || calculo.marca !== MARCA_PENDIENTES_INVENTARIO || !calculo.resumen) throw new Error(MSG_CALCULO_OTRA_VERSION);
  const lista = (actas || []).filter(Boolean);
  const porPeriodo = filasPorPeriodoInventario(lista);
  const resumen = [COLUMNAS_RESUMEN_INVENTARIO.map((c) => c.titulo), ...porPeriodo.filas, porPeriodo.total, [],
    ...filasResumenEquipos(calculo), [], ...filasFuentes(fuentes || {}, lista, ahoraMs)];
  const actasF = filasActasInventario(lista);
  const facturadosF = filasEquiposDe(lista, facturada);
  const preparadosF = filasEquiposDe(lista, sinEnviar);
  const pendF = filasPendientesInventario(calculo);
  const encabezado = (cols) => cols.map((c) => c.titulo);
  const G = GRUPOS_INVENTARIO;
  const cuenta = (g) => pendF.filter((f) => f[0] === g).length;
  const pendientes = { aMedias: cuenta(G.aMedias), preparada: cuenta(G.preparada), sinActa: cuenta(G.sinActa), fuera: cuenta(G.fuera) };
  return {
    hojas: [
      { nombre: NOMBRE_HOJA_INVENTARIO.resumen, columnas: COLUMNAS_RESUMEN_INVENTARIO, filas: resumen, filtro: false },
      { nombre: NOMBRE_HOJA_INVENTARIO.actas, columnas: COLUMNAS_ACTAS_INVENTARIO, filas: [encabezado(COLUMNAS_ACTAS_INVENTARIO), ...actasF], filtro: true },
      { nombre: NOMBRE_HOJA_INVENTARIO.facturados, columnas: COLUMNAS_EQUIPOS_INVENTARIO, filas: [encabezado(COLUMNAS_EQUIPOS_INVENTARIO), ...facturadosF], filtro: true },
      { nombre: NOMBRE_HOJA_INVENTARIO.preparados, columnas: COLUMNAS_EQUIPOS_INVENTARIO, filas: [encabezado(COLUMNAS_EQUIPOS_INVENTARIO), ...preparadosF], filtro: true },
      { nombre: NOMBRE_HOJA_INVENTARIO.pendientes, columnas: COLUMNAS_PENDIENTES_INVENTARIO, filas: [encabezado(COLUMNAS_PENDIENTES_INVENTARIO), ...pendF], filtro: true }
    ],
    cifras: {
      actas: lista.length,
      vigentes: lista.filter((a) => !anulada(a)).length,
      anuladas: lista.filter(anulada).length,
      facturadas: lista.filter(facturada).length,
      sinEnviar: lista.filter(sinEnviar).length,
      periodos: porPeriodo.filas.map((f) => ({ periodo: f[1] || '', vigentes: f[2], totalVigentes: f[3], cidet: f[4], cdm: f[5], facturado: f[8], preparadas: f[9], preparado: f[10] })),
      totalVigentes: porPeriodo.total[3],
      totalFacturado: porPeriodo.total[8],
      totalPreparado: porPeriodo.total[10],
      // Los EQUIPOS, como la pantalla (cada uno una vez): facturados = acta CIDET y acta CDM enviadas o aprobadas.
      equiposFacturados: calculo.resumen.facturados.total,
      equiposPendientes: pendientes.aMedias + pendientes.preparada + pendientes.sinActa,
      // Las FILAS de las hojas (en las dos de equipos en actas, una por equipo y por acta).
      filasEquiposEnActasFacturadas: facturadosF.length,
      filasEquiposEnActasPreparadas: preparadosF.length,
      filasPendientes: pendF.length,
      pendientes
    }
  };
}
