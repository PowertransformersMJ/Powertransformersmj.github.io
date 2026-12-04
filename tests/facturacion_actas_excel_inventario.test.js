// Facturación · «Descargar Excel» coherente con 99 §244.10 (sin ODT): las cinco hojas (dominio puro) y el libro escrito con
// la SheetJS de node_modules y vuelto a leer. Lo FACTURADO (actas enviadas o aprobadas) y lo PREPARADO sin enviar van por
// separado en «Resumen» y en «Actas»; «Equipos en actas facturadas» solo trae equipos de actas enviadas o aprobadas y
// «Equipos en actas preparadas», los de las sin enviar; «Pendientes» va por EQUIPO con su grupo; las cifras son las del
// cálculo que muestra la pantalla (el aviso dice los EQUIPOS de la pantalla, no las filas); un cálculo sin la marca de esta
// versión no arma nada (caché de 10 minutos). Y las COPIAS de 99 §244.8 (formatos, fechas de Excel, nombre del archivo,
// carga de SheetJS y armarLibro) dan lo mismo que el original, que este Excel ya no importa (lleva al módulo de ODT).
// Datos INVENTADOS (repo público): años 2031, matrículas y lugares de prueba.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import * as E from '../assets/js/domain/facturacion_actas_excel_inventario.js';
import * as U from '../assets/js/ui/facturacion/actas_excel_inventario.js';
import { calcularPendientesInventario, GRUPOS_INVENTARIO, NOTA_VALORES, NOTA_SIN_CATALOGO_INVENTARIO, NOTA_UNIVERSO_VACIO } from '../assets/js/domain/facturacion_pendientes_inventario.js';
import { calcularPendientes } from '../assets/js/domain/facturacion_pendientes.js';
import { agruparPorPeriodo, subtotalEquipo } from '../assets/js/domain/facturacion_actas.js';
// Los originales de 99 §244.8 (solo en la prueba: para fijar que las copias dan lo mismo).
import * as V from '../assets/js/domain/facturacion_actas_excel.js';
import * as VU from '../assets/js/ui/facturacion/actas_excel.js';

const { NOTA_TRANSPORTE, FORMATO_PESOS, FORMATO_FECHA, FORMATO_FECHA_HORA, serialDeMs } = E;
const XLSX = createRequire(import.meta.url)('xlsx');
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ── Datos inventados ───────────────────────────────────────────────────────────────────────────────────────────────
// Por equipo: 100 + 50 + 20 + 2×10 + 2×5 = 200; transporte (ítem 11) = 1000.
const INV = {
  catalogo: [{ id: 1, precio: 100 }, { id: 2, precio: 50 }, { id: 9, precio: 10 }, { id: 10, precio: 5 }, { id: 11, precio: 1000 }, { id: 13, precio: 20 }],
  ots: [
    { matricula: 'T1-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'SUCRE', zona: 'OCCIDENTE', ot: 9001 },
    { matricula: 'T2-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'SUCRE', zona: 'OCCIDENTE', ot: 9002 },
    { matricula: 'T3-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'SUCRE', zona: 'OCCIDENTE', ot: 9003 },
    { matricula: 'T1-Q/Q-ZZB', subestacion: 'BETA', departamento: 'CORDOBA', zona: 'OCCIDENTE', ot: 9004 },
    { matricula: 'T-ZZD01', subestacion: 'DELTA', departamento: 'BOLIVAR', zona: 'BOLIVAR', ot: 9006 },
    { matricula: 'T-ZZD02', subestacion: 'DELTA', departamento: 'BOLIVAR', zona: 'BOLIVAR', ot: 9007 },
    { matricula: 'T1-Q/Q-ZZE', subestacion: 'EPSILON', departamento: 'CESAR', zona: 'ORIENTE', ot: 9008 }
  ],
  tpts: [{ matricula: 'TPTZ1-ZZA', trafo: 'T1-Q/Q-ZZA', serie: 'SNTPT1', kva: 50 }, { matricula: 'TPTZ2-ZZA', trafo: 'T2-Q/Q-ZZA', serie: 'SNTPT2', kva: 50 }]
};
const QUIEN = { uid: 'fx_u1', nombre: 'Admin Inventado' };
const T0 = Date.UTC(2031, 3, 20, 15, 30);          // 10:30 en Colombia
const cidet = [{ id: 1, cantidad: 1, precio: 100 }, { id: 2, cantidad: 1, precio: 50 }];                                       // 150
const cdm = [{ id: 13, cantidad: 1, precio: 20 }, { id: 9, cantidad: 2, precio: 10 }, { id: 10, cantidad: 2, precio: 5 }];   // 50
const cdmT = [...cdm, { id: 11, cantidad: 1, precio: 1000 }];                                                                // 1050
const acta = (x) => ({ v: 1, zona: 'OCCIDENTE', departamento: 'SUCRE', periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', fechaActa: '2031-04-20',
  cargadoPor: QUIEN, cargadoEnMs: T0, estadoPor: QUIEN, estadoEnMs: T0, ...x, total: x.equipos.reduce((s, e) => s + subtotalEquipo(e), 0) });
const ACTAS = [
  // Abril: CIDET enviada + CDM aprobada (T1 y su TPT facturados; T2 solo en la CIDET: a medias, su CDM está preparada en mayo).
  acta({ id: 'a1', nombre: 'ACTA FICTICIA SUCRE CIDET ABRIL 2031', tipo: 'CIDET', estado: 'enviada',
    equipos: [{ matricula: 'T1-Q/Q-ZZA', ot: '9001', items: cidet }, { matricula: 'TPTZ1-ZZA', ot: '9001', items: cidet }, { matricula: 'T2-Q/Q-ZZA', ot: '9002', items: cidet }] }),
  acta({ id: 'a2', nombre: 'ACTA FICTICIA CDM SUCRE ABRIL 2031', tipo: 'CDM', estado: 'aprobada',
    equipos: [{ matricula: 'T1-Q/Q-ZZA', ot: '9001', items: cdmT }, { matricula: 'TPTZ1-ZZA', ot: '9001', items: cdm }] }),
  // Mayo: preparadas (sin enviar).
  acta({ id: 'a3', nombre: 'ACTA FICTICIA CDM SUCRE MAYO 2031', tipo: 'CDM', estado: 'preparada', periodo: '2031-05',
    equipos: [{ matricula: 'T2-Q/Q-ZZA', ot: '9002', items: cdmT }, { matricula: 'T3-Q/Q-ZZA', ot: '9003', items: cdm }] }),
  acta({ id: 'a4', nombre: 'ACTA FICTICIA BOLIVAR CIDET MAYO 2031', tipo: 'CIDET', estado: 'preparada', periodo: '2031-05', departamento: 'BOLIVAR', zona: 'BOLIVAR',
    equipos: [{ matricula: 'T-ZZD01', ot: '9006', items: cidet }, { matricula: 'T1-Q/Q-ZZE', ot: '9008', items: cidet }] }),
  // Una anulada: no cuenta ni suma.
  acta({ id: 'a5', nombre: 'ACTA FICTICIA CORDOBA CIDET MAYO 2031', tipo: 'CIDET', estado: 'anulada', periodo: '2031-05', departamento: 'CORDOBA',
    equipos: [{ matricula: 'T1-Q/Q-ZZB', ot: '9004', items: cidet }] })
];
const CALCULO = calcularPendientesInventario({ inventario: INV, actas: ACTAS });
const FUENTES = { actasLeidasEnMs: T0 + 60000, versionInventario: 7 };
const ARMADO = E.armarHojasInventario({ actas: ACTAS, calculo: CALCULO, fuentes: FUENTES, ahoraMs: T0 + 120000 });
const hoja = (nombre) => ARMADO.hojas.find((h) => h.nombre === nombre);
const valor = (c) => (c != null && typeof c === 'object' && 'v' in c ? c.v : c);
const objetos = (h) => h.filas.slice(1).map((f) => Object.fromEntries(h.columnas.map((c, i) => [c.titulo, valor(f[i])])));
const N = E.NOMBRE_HOJA_INVENTARIO;

describe('las hojas (dominio puro, 99 §244.10)', () => {
  test('los datos de prueba ejercen todos los grupos', () => {
    const s = CALCULO.resumen;
    assert.deepEqual([s.facturados.total, s.aMedias.total, s.preparada.total, s.sinActa.total, s.enActasFuera.total], [2, 1, 2, 3, 1]);
    assert.deepEqual([s.preparada.valor, s.sinActa.valor, s.aMedias.valor, s.enActasFuera.valor], [50 + 150, 3 * 200 + 3 * 1000, 1050, 150]);
  });
  test('cinco hojas, cada una con su encabezado en la PRIMERA fila; filtro en las tablas, no en «Resumen»', () => {
    assert.deepEqual(ARMADO.hojas.map((h) => h.nombre), ['Resumen', 'Actas', 'Equipos en actas facturadas', 'Equipos en actas preparadas', 'Pendientes']);
    for (const h of ARMADO.hojas) {
      assert.deepEqual(h.filas[0], h.columnas.map((c) => c.titulo), h.nombre);
      assert.ok(h.nombre.length <= 31, 'Excel admite hasta 31 caracteres en el nombre de una hoja');
      for (const c of h.columnas) assert.ok(Number.isInteger(c.ancho) && c.ancho >= 8, `${h.nombre}: ancho de «${c.titulo}»`);
      for (const f of h.filas) assert.ok(f.length <= h.columnas.length, `${h.nombre}: ninguna fila pasa de sus columnas`);
    }
    assert.deepEqual(ARMADO.hojas.map((h) => h.filtro), [false, true, true, true, true]);
  });
  test('ninguna hoja habla de ODT (ni sus fuentes)', () => {
    for (const h of ARMADO.hojas) for (const f of h.filas) for (const c of f) assert.doesNotMatch(String(valor(c) ?? ''), /\bODT\b|corte/i, h.nombre);
  });
  test('«Resumen» por mes: lo FACTURADO (enviadas y aprobadas) y lo PREPARADO sin enviar por separado; las anuladas no suman', () => {
    const h = hoja(N.resumen);
    const filas = h.filas.slice(1, 3).map((f) => f.map(valor));
    // Mes, Periodo, vigentes, total vigentes, CIDET fact., CDM fact., valor CIDET, valor CDM, total facturado, preparadas, valor preparado, enviadas, aprobadas, anuladas
    assert.deepEqual(filas, [
      ['Abril de 2031', '2031-04', 2, 450 + 1100, 1, 1, 450, 1100, 1550, 0, 0, 1, 1, 0],
      ['Mayo de 2031', '2031-05', 2, 1100 + 300, 0, 0, 0, 0, 0, 2, 1400, 0, 0, 1]
    ]);
    assert.deepEqual(h.filas[3].map(valor), ['Total', null, 4, 2950, 1, 1, 450, 1100, 1550, 2, 1400, 1, 1, 1]);
    // El total vigente es el «total del mes» de la pantalla (agruparPorPeriodo) = facturado + preparado.
    const pantalla = Object.fromEntries(agruparPorPeriodo(ACTAS).map((g) => [g.periodo, g.total]));
    for (const f of filas) { assert.equal(f[3], pantalla[f[1]], f[1]); assert.equal(f[3], f[8] + f[10], f[1] + ': vigentes = facturado + preparado'); }
    assert.deepEqual([ARMADO.cifras.totalFacturado, ARMADO.cifras.totalPreparado, ARMADO.cifras.totalVigentes], [1550, 1400, 2950]);
    assert.deepEqual(ARMADO.cifras.periodos.map((p) => [p.periodo, p.facturado, p.preparado]), [['2031-04', 1550, 0], ['2031-05', 0, 1400]]);
  });
  test('«Resumen»: los equipos de la UT con los grupos NUEVOS (las cifras de la pantalla) y las fuentes sin ODT', () => {
    const filas = hoja(N.resumen).filas.map((f) => f.map(valor));
    const fila = (t) => filas.find((f) => f[0] === t);
    const s = CALCULO.resumen;
    assert.deepEqual(fila('Equipos de la UT en el inventario'), ['Equipos de la UT en el inventario', 'Valor es', 'Equipos', 'Valor', 'Trafos', 'TPT', 'Nota']);
    assert.deepEqual(fila('Facturados (acta CIDET y acta CDM enviadas o aprobadas)').slice(0, 6), ['Facturados (acta CIDET y acta CDM enviadas o aprobadas)', null, s.facturados.total, null, 1, 1]);
    assert.deepEqual(fila('A medias (les falta el acta del otro tipo, enviada)').slice(0, 6), ['A medias (les falta el acta del otro tipo, enviada)', 'Real', 1, 1050, 1, 0]);
    assert.deepEqual(fila('En acta preparada (sin enviar)').slice(0, 6), ['En acta preparada (sin enviar)', 'Real', 2, 200, 2, 0]);
    // El lugar como en la pantalla (revisión de 99 §244.10): departamento y luego zona.
    assert.deepEqual(fila('En acta preparada · Bolívar · Zona Bolívar').slice(0, 6), ['En acta preparada · Bolívar · Zona Bolívar', 'Real', 1, 150, 1, 0]);
    assert.deepEqual(fila('En acta preparada · Sucre · Zona Occidente').slice(0, 6), ['En acta preparada · Sucre · Zona Occidente', 'Real', 1, 50, 1, 0]);
    assert.deepEqual(fila('Sin acta').slice(0, 6), ['Sin acta', 'Estimado', 3, 3600, 2, 1]);   // tres subestaciones: tres transportes
    assert.match(fila('Sin acta')[6], /Incluye 1 transporte \(\$ 1\.000\) de subestaciones donde el transporte ya está en otra acta: si van en la misma visita, el estimado baja eso\./);
    assert.deepEqual(fila('Sin acta · Bolívar · Zona Bolívar').slice(0, 6), ['Sin acta · Bolívar · Zona Bolívar', 'Estimado', 1, 1200, 1, 0]);
    assert.deepEqual(fila('Sin acta · Córdoba · Zona Occidente').slice(0, 6), ['Sin acta · Córdoba · Zona Occidente', 'Estimado', 1, 1200, 1, 0]);
    assert.deepEqual(fila('Sin acta · Sucre · Zona Occidente').slice(0, 6), ['Sin acta · Sucre · Zona Occidente', 'Estimado', 1, 1200, 0, 1]);
    assert.ok(fila(E.NOTA_FILAS_POR_ACTA), 'explica por qué las hojas de equipos en actas tienen más filas que equipos');
    assert.ok(!filas.some((f) => f[0] === NOTA_UNIVERSO_VACIO), 'con equipos de la UT, sin el aviso del inventario vacío');
    assert.deepEqual(fila('En actas, fuera del inventario de la UT (revisar a mano)').slice(0, 4), ['En actas, fuera del inventario de la UT (revisar a mano)', 'Real', 1, 150]);
    assert.deepEqual(fila('Total de equipos de la UT en el inventario').slice(0, 6), ['Total de equipos de la UT en el inventario', null, 8, null, 6, 2]);
    assert.ok(fila(NOTA_VALORES), 'la nota de los valores (la misma de la pantalla)');
    const zonas = filas.find((f) => /^La UT CIDET-CDM se factura solo en /.test(f[0] || ''));
    assert.match(zonas[0], /1 equipo del inventario está fuera de esas zonas \(sin zona o en una zona donde la UT no factura\): no se cuentan\.$/);
    // Fuentes: actas leídas (fecha de Excel con hora de Colombia), versión del inventario y cuándo se armó.
    assert.deepEqual(fila('Fuentes'), ['Fuentes', 'Fecha', 'Detalle']);
    const leidas = hoja(N.resumen).filas.find((f) => f[0] === 'Actas registradas leídas el');
    assert.deepEqual(leidas[1], { v: serialDeMs(T0 + 60000), z: FORMATO_FECHA_HORA });
    assert.equal(leidas[2], '5 actas registradas · 4 vigentes · 1 anulada');
    assert.equal(fila('Inventario del generador de Aceite')[1], 'versión 7');
    assert.equal(valor(fila('Excel armado el')[1]), serialDeMs(T0 + 120000));
    assert.equal(filas.filter((f) => f[0] === 'Fuentes').length, 1);
  });
  test('«Actas»: cada acta dice si cuenta como facturada, preparada o anulada; las columnas «Facturado» y «Preparado» suman lo de «Resumen»', () => {
    const filas = objetos(hoja(N.actas));
    assert.equal(filas.length, 5);
    assert.deepEqual(filas.map((f) => [f.Acta, f.Estado, f['Cuenta como'], f['Total del acta'], f['Facturado (enviada o aprobada)'], f['Preparado (sin enviar)']]), [
      [ACTAS[1].nombre, 'Aprobada', 'Facturada', 1100, 1100, null],
      [ACTAS[0].nombre, 'Enviada', 'Facturada', 450, 450, null],
      [ACTAS[2].nombre, 'Preparada', 'Preparada (sin enviar)', 1100, null, 1100],
      [ACTAS[3].nombre, 'Preparada', 'Preparada (sin enviar)', 300, null, 300],
      [ACTAS[4].nombre, 'Anulada', 'No: anulada', 150, null, null]
    ]);
    const suma = (k) => filas.reduce((s, f) => s + (f[k] || 0), 0);
    assert.deepEqual([suma('Facturado (enviada o aprobada)'), suma('Preparado (sin enviar)')], [ARMADO.cifras.totalFacturado, ARMADO.cifras.totalPreparado]);
  });
  test('«Equipos en actas facturadas»: SOLO equipos de actas enviadas o aprobadas; «Equipos en actas preparadas»: los de las sin enviar', () => {
    const fact = objetos(hoja(N.facturados));
    assert.deepEqual(fact.map((f) => [f.Acta, f.Estado, f['Matrícula'], f['Subtotal del equipo']]), [
      [ACTAS[1].nombre, 'Aprobada', 'T1-Q/Q-ZZA', 1050], [ACTAS[1].nombre, 'Aprobada', 'TPTZ1-ZZA', 50],
      [ACTAS[0].nombre, 'Enviada', 'T1-Q/Q-ZZA', 150], [ACTAS[0].nombre, 'Enviada', 'TPTZ1-ZZA', 150], [ACTAS[0].nombre, 'Enviada', 'T2-Q/Q-ZZA', 150]
    ]);
    assert.equal(fact.reduce((s, f) => s + f['Subtotal del equipo'], 0), ARMADO.cifras.totalFacturado, 'la suma es lo facturado');
    assert.equal(fact.find((f) => f['Matrícula'] === 'T1-Q/Q-ZZA' && /CDM/.test(f.Acta))['Ítems (id×cantidad)'], '13×1, 9×2, 10×2, 11×1');
    const prep = objetos(hoja(N.preparados));
    assert.deepEqual(prep.map((f) => [f.Periodo, f.Estado, f['Matrícula']]), [['2031-05', 'Preparada', 'T2-Q/Q-ZZA'], ['2031-05', 'Preparada', 'T3-Q/Q-ZZA'], ['2031-05', 'Preparada', 'T-ZZD01'], ['2031-05', 'Preparada', 'T1-Q/Q-ZZE']]);
    assert.equal(prep.reduce((s, f) => s + f['Subtotal del equipo'], 0), ARMADO.cifras.totalPreparado);
    assert.ok(![...fact, ...prep].some((f) => f['Matrícula'] === 'T1-Q/Q-ZZB'), 'los de la anulada, en ninguna');
    // Filas (una por equipo y por acta) ≠ equipos facturados (los de la pantalla): el aviso dice los equipos.
    assert.deepEqual([ARMADO.cifras.filasEquiposEnActasFacturadas, ARMADO.cifras.filasEquiposEnActasPreparadas], [5, 4]);
    assert.deepEqual([ARMADO.cifras.equiposFacturados, ARMADO.cifras.equiposPendientes], [CALCULO.resumen.facturados.total, 6]);
    assert.equal(ARMADO.cifras.equiposFacturados, 2, 'T1 y su TPT: no los 5 renglones de la hoja');
  });
  test('«Pendientes»: una fila por EQUIPO con su grupo (a medias, en acta preparada, sin acta, en actas fuera del inventario) y su valor', () => {
    const filas = objetos(hoja(N.pendientes));
    const G = GRUPOS_INVENTARIO;
    assert.deepEqual(filas.map((f) => [f.Grupo, f['Matrícula'], f.Tipo, f.Valor, f['Valor es']]), [
      [G.aMedias, 'T2-Q/Q-ZZA', 'Trafo', 1050, 'Real'],
      [G.preparada, 'T-ZZD01', 'Trafo', 150, 'Real'],
      [G.preparada, 'T3-Q/Q-ZZA', 'Trafo', 50, 'Real'],
      [G.sinActa, 'T-ZZD02', 'Trafo', 1200, 'Estimado'],
      [G.sinActa, 'T1-Q/Q-ZZB', 'Trafo', 1200, 'Estimado'],
      [G.sinActa, 'TPTZ2-ZZA', 'TPT', 1200, 'Estimado'],   // la única de ALFA sin acta: lleva el transporte
      [G.fuera, 'T1-Q/Q-ZZE', 'Trafo', 150, 'Real']
    ]);
    assert.deepEqual(ARMADO.cifras.pendientes, { aMedias: 1, preparada: 2, sinActa: 3, fuera: 1 });
    assert.equal(filas.length, ARMADO.cifras.filasPendientes);
    // Las cifras del cálculo (la pantalla), grupo por grupo.
    const s = CALCULO.resumen;
    const de = (g) => filas.filter((f) => f.Grupo === g);
    assert.deepEqual([de(G.aMedias).length, de(G.preparada).length, de(G.sinActa).length, de(G.fuera).length], [s.aMedias.total, s.preparada.total, s.sinActa.total, s.enActasFuera.total]);
    assert.equal(de(G.preparada).reduce((x, f) => x + f.Valor, 0), s.preparada.valor);
    assert.equal(de(G.sinActa).reduce((x, f) => x + f.Valor, 0), s.sinActa.valor);
    // Columnas: zona y departamento con su etiqueta, subestación, OT del inventario, el trafo del TPT, actas y nota.
    const tpt = filas.find((f) => f['Matrícula'] === 'TPTZ2-ZZA');
    assert.deepEqual([tpt.Zona, tpt.Departamento, tpt['Subestación'], tpt['Trafo del TPT'], tpt['OT (inventario)'], tpt.Actas], ['Occidente', 'Sucre', 'ALFA', 'T2-Q/Q-ZZA', '9002', null]);
    assert.equal(tpt.Nota, NOTA_TRANSPORTE + ' En esta subestación el transporte (ítem 11) ya está en las actas ACTA FICTICIA CDM SUCRE ABRIL 2031 · ACTA FICTICIA CDM SUCRE MAYO 2031: si este equipo va en la misma visita, el estimado baja $ 1.000.',
      'la primera fila de ALFA que queda sin acta lleva el transporte, y dice que ya está en otras actas');
    const am = filas.find((f) => f.Grupo === G.aMedias);
    assert.equal(am.Actas, `${ACTAS[0].nombre} (Enviada) · ${ACTAS[2].nombre} (Preparada)`);
    assert.match(am.Nota, /le falta el acta CDM, que está en el acta ACTA FICTICIA CDM SUCRE MAYO 2031, sin enviar: falta enviarla\.$/);
    const fu = filas.find((f) => f.Grupo === G.fuera);
    assert.deepEqual([fu.Zona, fu.Departamento], ['Oriente', 'Cesar']);
    assert.match(fu.Nota, /^El inventario del generador de Aceite lo tiene en la Zona Oriente, donde la UT no factura\./);
    assert.equal(filas.find((f) => f['Matrícula'] === 'T1-Q/Q-ZZB')['Trafo del TPT'], null);
  });
  test('sin todos los ítems en el catálogo: «Sin acta» sin valor y la nota lo dice', () => {
    const inv = { ...INV, catalogo: INV.catalogo.filter((i) => i.id !== 11) };
    const r = E.armarHojasInventario({ actas: ACTAS, calculo: calcularPendientesInventario({ inventario: inv, actas: ACTAS }), fuentes: FUENTES, ahoraMs: T0 });
    const pend = objetos(r.hojas[4]);
    assert.ok(pend.filter((f) => f.Grupo === GRUPOS_INVENTARIO.sinActa).every((f) => f.Valor == null && f['Valor es'] == null));
    const res = r.hojas[0].filas.map((f) => f.map(valor));
    assert.ok(res.some((f) => f[0] === NOTA_SIN_CATALOGO_INVENTARIO) && !res.some((f) => f[0] === NOTA_VALORES));
    assert.deepEqual(res.find((f) => f[0] === 'Sin acta').slice(1, 4), [null, 3, null]);
  });
  test('«Resumen» (revisión): el inventario sin equipos de la UT lo dice; un equipo en más de un acta del mismo tipo, también', () => {
    const vacio = { ...INV, ots: INV.ots.map((o) => ({ ...o, zona: '' })) };
    const r = E.armarHojasInventario({ actas: ACTAS, calculo: calcularPendientesInventario({ inventario: vacio, actas: ACTAS }), fuentes: FUENTES, ahoraMs: T0 });
    const res = r.hojas[0].filas.map((f) => f.map(valor));
    assert.ok(res.some((f) => f[0] === NOTA_UNIVERSO_VACIO));
    assert.deepEqual(res.find((f) => f[0] === 'Total de equipos de la UT en el inventario').slice(2, 3), [0]);
    const dobles = [...ACTAS, acta({ id: 'a6', nombre: 'ACTA FICTICIA CDM SUCRE JUNIO 2031', tipo: 'CDM', estado: 'preparada', periodo: '2031-06', equipos: [{ matricula: 'T3-Q/Q-ZZA', ot: '9003', items: cdm }] })];
    const r2 = E.armarHojasInventario({ actas: dobles, calculo: calcularPendientesInventario({ inventario: INV, actas: dobles }), fuentes: FUENTES, ahoraMs: T0 });
    const res2 = r2.hojas[0].filas.map((f) => f.map(valor));
    assert.ok(res2.some((f) => /^1 equipo de la UT está en más de un acta del mismo tipo \(CIDET o CDM\): se cobraría dos veces\./.test(f[0] || '')));
    const t3 = objetos(r2.hojas[4]).find((f) => f['Matrícula'] === 'T3-Q/Q-ZZA');
    assert.match(t3.Nota, /Está en 2 actas CDM \(ACTA FICTICIA CDM SUCRE MAYO 2031 · ACTA FICTICIA CDM SUCRE JUNIO 2031\): revise que no se cobre dos veces\.$/);
  });
  test('un acta con un estado que no es ninguno de los 4 (Firestore no lo admite): nunca cuenta como facturada en ninguna hoja', () => {
    const rara = [...ACTAS, acta({ id: 'a7', nombre: 'ACTA FICTICIA CIDET RARA MAYO 2031', tipo: 'CIDET', estado: 'rara', periodo: '2031-05', equipos: [{ matricula: 'T3-Q/Q-ZZA', ot: '9003', items: cidet }] })];
    const r = E.armarHojasInventario({ actas: rara, calculo: calcularPendientesInventario({ inventario: INV, actas: rara }), fuentes: FUENTES, ahoraMs: T0 });
    const fila = objetos(r.hojas[1]).find((f) => f.Acta === 'ACTA FICTICIA CIDET RARA MAYO 2031');
    assert.deepEqual([fila.Estado, fila['Cuenta como'], fila['Facturado (enviada o aprobada)'], fila['Preparado (sin enviar)']], ['Estado desconocido', 'Preparada (sin enviar)', null, 150]);
    assert.ok(objetos(r.hojas[3]).some((f) => f.Acta === 'ACTA FICTICIA CIDET RARA MAYO 2031'), 'sus equipos, en «Equipos en actas preparadas»');
    assert.ok(!objetos(r.hojas[2]).some((f) => f.Acta === 'ACTA FICTICIA CIDET RARA MAYO 2031'), 'y no en «Equipos en actas facturadas»');
  });
  test('un cálculo de OTRA versión (sin la marca: el de las ODT, o nada) no arma nada y lo dice', () => {
    const viejo = calcularPendientes({ odts: [], inventario: INV, actas: ACTAS });
    for (const calculo of [viejo, null, undefined, { ...CALCULO, marca: 'otra' }]) {
      assert.throws(() => E.armarHojasInventario({ actas: ACTAS, calculo, fuentes: FUENTES }), (e) => e.message === E.MSG_CALCULO_OTRA_VERSION);
    }
  });
});

describe('el libro (SheetJS de node_modules, escrito y vuelto a leer)', () => {
  function capturador() {
    const entregas = [];
    return { entregas, entregar: (X, wb, nombre) => { entregas.push({ nombre, libro: X.read(X.write(wb, { bookType: 'xlsx', type: 'buffer', compression: true }), { cellNF: true, cellStyles: true }) }); } };
  }
  const ahora = () => new Date(T0);
  test('descargarExcelInventario: nombre con la fecha de Colombia, mensaje con las cifras, las cinco hojas', async () => {
    const c = capturador();
    const r = await U.descargarExcelInventario({ actas: ACTAS, calculo: CALCULO, fuentes: FUENTES, cargarXlsx: () => XLSX, entregar: c.entregar, ahora });
    assert.equal(r.nombre, 'Facturacion_UT_CIDET_CDM_2031-04-20.xlsx');
    // Los EQUIPOS de la pantalla (2 facturados), no las filas de la hoja (5): revisión de 99 §244.10.
    assert.equal(r.mensaje, 'Listo: se descargó «Facturacion_UT_CIDET_CDM_2031-04-20.xlsx» con 5 actas registradas (2 facturadas · 2 preparadas sin enviar), 2 equipos facturados (acta CIDET y acta CDM enviadas o aprobadas) y 6 equipos pendientes (a medias, en acta preparada o sin acta); además, 1 equipo en actas, fuera del inventario de la UT.');
    assert.equal(c.entregas.length, 1);
    assert.deepEqual(c.entregas[0].libro.SheetNames, ['Resumen', 'Actas', 'Equipos en actas facturadas', 'Equipos en actas preparadas', 'Pendientes']);
    // Sin equipos fuera, el mensaje termina en los pendientes.
    const sinFuera = ACTAS.map((a) => (a.id === 'a4' ? { ...a, equipos: a.equipos.slice(0, 1), total: 150 } : a));
    const r2 = await U.descargarExcelInventario({ actas: sinFuera, calculo: calcularPendientesInventario({ inventario: INV, actas: sinFuera }), fuentes: FUENTES, cargarXlsx: () => XLSX, entregar: capturador().entregar, ahora });
    assert.match(r2.mensaje, /y 6 equipos pendientes \(a medias, en acta preparada o sin acta\)\.$/);
  });
  test('encabezado en la fila 1, pesos con formato de pesos, fechas como fechas, conteos sin formato; filtro en las tablas y no en «Resumen»', async () => {
    const c = capturador();
    await U.descargarExcelInventario({ actas: ACTAS, calculo: CALCULO, fuentes: FUENTES, cargarXlsx: () => XLSX, entregar: c.entregar, ahora });
    const { Sheets } = c.entregas[0].libro;
    const filas = (h) => XLSX.utils.sheet_to_json(Sheets[h], { header: 1, defval: null, raw: true });
    for (const h of ARMADO.hojas) assert.deepEqual(filas(h.nombre)[0], h.columnas.map((x) => x.titulo), h.nombre);
    const r = Sheets.Resumen;
    assert.deepEqual([r.D2.v, r.D2.z, r.I2.v, r.I2.z, r.K3.v, r.K3.z], [1550, FORMATO_PESOS, 1550, FORMATO_PESOS, 1400, FORMATO_PESOS]);
    assert.notEqual(r.E2.z, FORMATO_PESOS, 'un conteo de actas no lleva formato de pesos');
    // En el bloque de equipos: el valor con pesos, los conteos sin formato.
    const i = filas('Resumen').findIndex((f) => f[0] === 'Sin acta');
    const celda = (col) => r[XLSX.utils.encode_cell({ r: i, c: col })];
    assert.deepEqual([celda(2).v, celda(3).v, celda(3).z], [3, 3600, FORMATO_PESOS]);
    for (const col of [2, 4, 5]) assert.notEqual(celda(col).z, FORMATO_PESOS, 'equipos, trafos y TPT: conteos, sin pesos');
    assert.equal(r['!autofilter'], undefined);
    const a = Sheets.Actas;
    assert.deepEqual([a.G2.t, a.G2.z, a.M2.z, a.N2.z, a.O4.z, a.Q2.z], ['n', FORMATO_FECHA, FORMATO_PESOS, FORMATO_PESOS, FORMATO_PESOS, FORMATO_FECHA_HORA]);
    assert.equal(a['!autofilter'].ref, 'A1:S6');
    assert.equal(Sheets['Equipos en actas facturadas']['!autofilter'].ref, 'A1:I6');
    assert.equal(Sheets['Equipos en actas preparadas']['!autofilter'].ref, 'A1:I5');
    const p = Sheets.Pendientes;
    assert.equal(p['!autofilter'].ref, 'A1:L8');
    assert.deepEqual([p.J2.v, p.J2.z, p.K2.v], [1050, FORMATO_PESOS, 'Real']);
  });
  test('si el lector de Excel no carga, o el cálculo es de otra versión: error claro y NO se entrega nada', async () => {
    const c = capturador();
    await assert.rejects(U.descargarExcelInventario({ actas: ACTAS, calculo: CALCULO, fuentes: FUENTES, cargarXlsx: () => Promise.reject(new Error('red')), entregar: c.entregar, ahora }),
      (e) => U.mensajeDeError(e) === 'No se pudo descargar el lector de Excel. Revise la conexión y vuelva a intentarlo.');
    await assert.rejects(U.descargarExcelInventario({ actas: ACTAS, calculo: calcularPendientes({ odts: [], inventario: INV, actas: ACTAS }), fuentes: FUENTES, cargarXlsx: () => XLSX, entregar: c.entregar, ahora }),
      (e) => U.mensajeDeError(e) === 'No se pudo armar el Excel y no se descargó nada: los pendientes de la pestaña son de otra versión de la página; recárguela. Vuelva a intentarlo.');
    assert.equal(c.entregas.length, 0);
  });
});

describe('las COPIAS de 99 §244.8 dan lo mismo que el original (este Excel ya no lo importa: lleva al módulo de ODT)', () => {
  test('formatos, nota del transporte, fechas de Excel, nombre del archivo e ítems: iguales al original', () => {
    for (const k of ['FORMATO_PESOS', 'FORMATO_FECHA', 'FORMATO_FECHA_HORA', 'NOTA_TRANSPORTE']) assert.equal(E[k], V[k], k);
    for (const iso of ['2031-04-01', '2031-12-31', '2000-02-29', '2031-02-30', '', null, '31/04/2031', undefined]) assert.equal(E.serialDeIso(iso), V.serialDeIso(iso), String(iso));
    for (const ms of [T0, 0, Date.UTC(2031, 0, 1, 4, 59), Date.UTC(2031, 0, 1, 5, 0), Date.UTC(2030, 11, 31, 23, 30), NaN, null, '1', undefined]) {
      assert.equal(E.serialDeMs(ms), V.serialDeMs(ms), String(ms));
      assert.equal(E.nombreArchivoActas(ms), V.nombreArchivoActas(ms), String(ms));
    }
    for (const d of [new Date(T0), new Date(Date.UTC(2031, 0, 1, 4, 0)), new Date(NaN)]) assert.equal(E.nombreArchivoActas(d), V.nombreArchivoActas(d));
    for (const e of [{ items: cdmT }, { items: [] }, {}, null, { items: 'x' }]) assert.equal(E.textoItems(e), V.textoItems(e));
  });
  test('SheetJS: la misma URL y la misma huella SRI (= la del archivo de node_modules); los mismos textos del lector', () => {
    assert.deepEqual([U.SHEETJS_URL, U.SHEETJS_SRI], [VU.SHEETJS_URL, VU.SHEETJS_SRI]);
    assert.equal(U.SHEETJS_URL, 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
    const local = readFileSync(join(RAIZ, 'node_modules', 'xlsx', 'dist', 'xlsx.full.min.js'));
    assert.equal(U.SHEETJS_SRI, 'sha512-' + createHash('sha512').update(local).digest('base64'));
    assert.equal(U.TEXTOS_EXCEL_INVENTARIO.sinLector, VU.TEXTOS_EXCEL_ACTAS.sinLector);
    for (const m of ['Algo raro.', '', VU.TEXTOS_EXCEL_ACTAS.sinLector, E.MSG_CALCULO_OTRA_VERSION]) assert.equal(U.mensajeDeError(new Error(m)), VU.mensajeDeError(new Error(m)), m);
    assert.equal(U.mensajeDeError(null), VU.mensajeDeError(null));
  });
  test('armarLibro: el mismo libro que el original con las mismas hojas (valores, formatos, filtros y anchos)', () => {
    const escrito = (X, wb) => X.read(X.write(wb, { bookType: 'xlsx', type: 'buffer', compression: true }), { cellNF: true, cellStyles: true });
    const a = escrito(XLSX, U.armarLibro(XLSX, ARMADO.hojas));
    const b = escrito(XLSX, VU.armarLibro(XLSX, ARMADO.hojas));
    assert.deepEqual(a.SheetNames, b.SheetNames);
    for (const n of a.SheetNames) {
      const limpia = (ws) => Object.fromEntries(Object.entries(ws).map(([k, v]) => [k, v && typeof v === 'object' && 'v' in v ? { t: v.t, v: v.v, z: v.z } : v]));
      assert.deepEqual(limpia(a.Sheets[n]), limpia(b.Sheets[n]), n);
    }
    // entregarLibro: escribe con SheetJS (writeFile), como el original.
    const llamadas = [];
    const X = { writeFile: (...xs) => llamadas.push(xs) };
    U.entregarLibro(X, 'wb', 'n.xlsx'); VU.entregarLibro(X, 'wb', 'n.xlsx');
    assert.deepEqual(llamadas[0], llamadas[1]);
  });
  // Con su propio tiempo máximo: si el reloj se perdiera, la promesa no se resolvería nunca y la prueba debe FALLAR, no colgarse.
  test('cargarSheetJS (la copia): si no carga a tiempo (o falla), rechaza con el mensaje del lector, quita el script y deja reintentar', { timeout: 5000 }, async () => {
    const g = globalThis;
    const antes = { window: g.window, document: g.document };
    const puestos = []; const quitados = [];
    g.window = {};
    g.document = { createElement: () => { const s = { remove() { quitados.push(s); } }; return s; }, head: { appendChild: (s) => { puestos.push(s); } } };
    try {
      const p1 = U.cargarSheetJS(20);
      assert.equal(U.cargarSheetJS(20), p1, 'mientras carga, una sola promesa (un solo script)');
      await assert.rejects(p1, (e) => e.message === U.TEXTOS_EXCEL_INVENTARIO.sinLector);
      assert.deepEqual([puestos.length, quitados.length, puestos[0].onload, puestos[0].onerror], [1, 1, null, null], 'el script que no cargó se quita');
      const p2 = U.cargarSheetJS(20);
      assert.notEqual(p2, p1);
      assert.deepEqual([puestos.length, puestos[1].src, puestos[1].integrity, puestos[1].crossOrigin], [2, U.SHEETJS_URL, U.SHEETJS_SRI, 'anonymous']);
      puestos[1].onerror();
      await assert.rejects(p2, (e) => e.message === U.TEXTOS_EXCEL_INVENTARIO.sinLector);
      assert.equal(quitados.length, 2);
      const p3 = U.cargarSheetJS(20);
      g.window.XLSX = XLSX;
      puestos[2].onload();
      assert.equal(await p3, XLSX);
      await new Promise((r) => { setTimeout(r, 50); });
      assert.equal(quitados.length, 2, 'pasado el tiempo máximo, el script que cargó sigue puesto');
      assert.equal(await U.cargarSheetJS(20), XLSX, 'con la librería ya puesta, no pide otro script');
      assert.equal(puestos.length, 3);
    } finally {
      if (antes.window === undefined) delete g.window; else g.window = antes.window;
      if (antes.document === undefined) delete g.document; else g.document = antes.document;
    }
  });
  test('la carga de SheetJS, armarLibro y entregarLibro son el MISMO código que el original (salvo el nombre de sus textos)', () => {
    const fuente = (ruta) => readFileSync(join(RAIZ, ruta), 'utf8');
    const trozo = (js, ini, fin) => { const i = js.indexOf(ini); assert.ok(i >= 0, ini); return js.slice(i, js.indexOf(fin, i)); };
    const nuevo = fuente('assets/js/ui/facturacion/actas_excel_inventario.js');
    const viejo = fuente('assets/js/ui/facturacion/actas_excel.js');
    const parte = (js) => trozo(js, '// ── SheetJS (solo al pulsar el botón)', '/**\n * Todo el camino del botón').replace(/TEXTOS_EXCEL_(ACTAS|INVENTARIO)/g, 'TEXTOS');
    assert.ok(parte(nuevo).length > 1500, 'encontré el trozo');
    assert.equal(parte(nuevo), parte(viejo));
  });
});
