// Facturación · «Actas y pendientes · UT CIDET-CDM» · DESCARGAR EXCEL (99 §244.8): las cuatro hojas (dominio puro) y el
// libro escrito con la SheetJS de node_modules y vuelto a leer (encabezado en la fila 1, anchos, pesos con su formato,
// fechas como fechas, filtro en las tablas y no en «Resumen»); los totales por mes son los de la pantalla
// (agruparPorPeriodo), las anuladas no suman pero salen marcadas, los grupos de pendientes y su valor estimado cuadran con
// calcularPendientes; la huella SRI de SheetJS; y la revisión estática de la pestaña (botón, import() al pulsar, foto de
// lo que muestra, nada como HTML). Datos INVENTADOS (repo público): años 2031, matrículas y lugares de prueba.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import * as E from '../assets/js/domain/facturacion_actas_excel.js';
import * as U from '../assets/js/ui/facturacion/actas_excel.js';
import { calcularPendientes } from '../assets/js/domain/facturacion_pendientes.js';
import { agruparPorPeriodo, subtotalEquipo } from '../assets/js/domain/facturacion_actas.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');
const XLSX = createRequire(import.meta.url)('xlsx');
/** El código sin comentarios (las cabeceras explican lo que NO se usa). */
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

// ── Datos inventados ───────────────────────────────────────────────────────────────────────────────────────────────
const UT = 'UNION TEMPORAL CIDET - CDM';
// Por equipo: 100 + 50 + 20 + 2×10 + 2×5 = 200; transporte (ítem 11) = 1000.
const INV = {
  catalogo: [{ id: 1, precio: 100 }, { id: 2, precio: 50 }, { id: 9, precio: 10 }, { id: 10, precio: 5 }, { id: 11, precio: 1000 }, { id: 13, precio: 20 }],
  ots: [
    { matricula: 'T1-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9001, sn: 'SNX1001' },
    { matricula: 'T2-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9002, sn: 'SNX1002' },
    { matricula: 'T3-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9003, sn: 'SNX1003' },
    { matricula: 'T1-Q/Q-ZZB', subestacion: 'BETA', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9004, sn: 'SNX1004' },
    { matricula: 'T1-Q/Q-ZZC', subestacion: 'ALFA', departamento: 'DEP DOS', zona: 'BOLIVAR', ot: 9005, sn: 'SNX1005' },
    { matricula: 'T-ZZD01', subestacion: 'DELTA', departamento: 'DEP DOS', zona: 'BOLIVAR', ot: 9006, sn: 'SNX1006' }
  ],
  tpts: [{ matricula: 'TPTZ1-ZZA', trafo: 'T1-Q/Q-ZZA', serie: 'SNTPT1', kva: 50 }, { matricula: 'TPTZ2-ZZA', trafo: 'T2-Q/Q-ZZA', serie: 'SNTPT2', kva: 50 },
    { matricula: 'TPTZ3-ZZB', trafo: 'T1-Q/Q-ZZB', serie: 'SNTPT3', kva: 50 }]
};
let n = 0;
const odt = (x) => ({ nro: String(++n).padStart(8, '9'), empresa: UT, tipo: 'MANTENIMIENTO PREDICTIVO', zona: 'OCCIDENTE', subestacion: 'ALFA', prevista: '2031-04-02', cerrada: '', estado: 'CERRADA', principal: false, azt: '', jefe: '', ejecucion: '2031-04-03', equipo: 'TRANSFORMADOR DE POTENCIA 5 MVA T1Q/QZZA', ...x });
const ODTS = [
  odt({}),                                                                                         // T1: facturada (CIDET + CDM); su TPTZ1 solo en la CIDET
  odt({ equipo: 'TRANSFORMADOR T2Q/QZZA', ejecucion: '2031-04-05' }),                              // T2: sin facturar, arrastra TPTZ2 (en la CIDET: a medias)
  odt({ equipo: 'TRANSFORMADOR T3Q/QZZA', ejecucion: '2031-04-06' }),                              // T3: sin facturar, misma subestación
  odt({ equipo: 'TRANSFORMADOR T1Q/QZZB', subestacion: 'BETA', ejecucion: '2031-04-07' }),          // otra subestación: otro transporte
  odt({ equipo: 'TRANSFORMADOR T1Q/QZZC', zona: 'BOLIVAR', ejecucion: '2031-05-03', prevista: '2031-05-03' }), // a medias (la CDM está anulada)
  odt({ equipo: 'TRANSFORMADOR TZZD01', zona: 'BOLIVAR', subestacion: 'DELTA', estado: 'GENERADA', ejecucion: '', prevista: '2031-06-02' }),
  odt({ equipo: 'NADA RECONOCIBLE', subestacion: 'OMEGA' }),                                        // sin reconocer
  odt({ estado: 'NO EJECUTADA' }),                                                                  // otro estado: solo se cuenta
  odt({ zona: 'ORIENTE' }),                                                                         // fuera de zona
  odt({ equipo: 'TRANSFORMADOR DE POTENCIAL TPTZ3ZZB', subestacion: 'BETA', ejecucion: '2031-04-08' }), // un TPT con su PROPIA ODT, sin facturar
  odt({ ejecucion: '2031-03-30', prevista: '2031-04-05' })                                          // T1 otra vez: facturada por su fecha PREVISTA
];
const QUIEN = { uid: 'fx_u1', nombre: 'Admin Inventado' };
const OTRO = { uid: 'fx_u2', nombre: 'Otra Admin Inventada' };
const T0 = Date.UTC(2031, 3, 20, 15, 30);          // 10:30 en Colombia
const cidet = [{ id: 1, cantidad: 1, precio: 100 }, { id: 2, cantidad: 1, precio: 50 }];
const cdm = [{ id: 13, cantidad: 1, precio: 20 }, { id: 9, cantidad: 2, precio: 10 }, { id: 10, cantidad: 2, precio: 5 }];
const acta = (x) => ({ v: 1, zona: 'OCCIDENTE', departamento: 'DEP UNO', periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', fechaActa: '2031-04-20',
  cargadoPor: QUIEN, cargadoEnMs: T0, estadoPor: QUIEN, estadoEnMs: T0, ...x, total: x.equipos.reduce((s, e) => s + subtotalEquipo(e), 0) });
const ACTAS = [
  acta({ id: 'a1', nombre: 'ACTA DE CONCILIACIÓN DEP UNO CIDET ABRIL 2031', tipo: 'CIDET', estado: 'enviada',
    equipos: [{ matricula: 'T1-Q/Q-ZZA', ot: '9001', items: cidet }, { matricula: 'TPTZ1-ZZA', ot: '9001', items: cidet }, { matricula: 'TPTZ2-ZZA', ot: '9002', items: cidet }] }),
  acta({ id: 'a2', nombre: 'ACTA DE CONCILIACIÓN CDM DEP UNO ABRIL 2031', tipo: 'CDM', estado: 'aprobada', equipos: [{ matricula: 'T1-Q/Q-ZZA', ot: '9001', items: cdm }] }),
  acta({ id: 'a3', nombre: 'ACTA DE CONCILIACIÓN DEP DOS CIDET MAYO 2031', tipo: 'CIDET', estado: 'preparada', departamento: 'DEP DOS', zona: 'BOLIVAR', periodo: '2031-05',
    servicioDesde: '2031-05-01', servicioHasta: '2031-05-15', fechaActa: '2031-05-20', equipos: [{ matricula: 'T1-Q/Q-ZZC', ot: '9005', items: cidet }] }),
  acta({ id: 'a4', nombre: 'ACTA DE CONCILIACIÓN CDM DEP DOS MAYO 2031', tipo: 'CDM', estado: 'anulada', departamento: 'DEP DOS', zona: 'BOLIVAR', periodo: '2031-05',
    servicioDesde: '2031-05-01', servicioHasta: '2031-05-15', fechaActa: '2031-05-20', estadoPor: OTRO, estadoEnMs: T0 + 3600000, equipos: [{ matricula: 'T1-Q/Q-ZZC', ot: '9005', items: cdm }] })
];
const CALCULO = calcularPendientes({ odts: ODTS, inventario: INV, actas: ACTAS });
const FUENTES = { datosOdt: 'un sello inventado', corteGuardadoEnMs: T0, corteGuardadoPor: 'Admin Inventado', actasLeidasEnMs: T0 + 60000, versionInventario: 7 };
const ARMADO = E.armarHojasActas({ actas: ACTAS, calculo: CALCULO, inventario: INV, fuentes: FUENTES, ahoraMs: T0 + 120000 });
const hoja = (nombre) => ARMADO.hojas.find((h) => h.nombre === nombre);
const valor = (c) => (c != null && typeof c === 'object' && 'v' in c ? c.v : c);
const col = (h, titulo) => h.columnas.findIndex((c) => c.titulo === titulo);
/** Las filas de datos de una hoja como objetos {título → valor} (sin el encabezado). */
const objetos = (h) => h.filas.slice(1).map((f) => Object.fromEntries(h.columnas.map((c, i) => [c.titulo, valor(f[i])])));
const fechaDe = (serial) => { const d = XLSX.SSF.parse_date_code(serial); return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`; };

describe('«Resumen» explica las ODT que salen por el inventario del generador de Aceite (99 §244.9)', () => {
  const texto = (calculo) => E.armarHojasActas({ actas: ACTAS, calculo, inventario: INV, fuentes: FUENTES, ahoraMs: T0 + 120000 })
    .hojas.find((h) => h.nombre === 'Resumen').filas.flat().map(valor).filter((v) => typeof v === 'string').join(' | ');
  const con = (lista, fueraDeZona) => ({ ...CALCULO, resumen: { ...CALCULO.resumen, fueraDeZona, fueraPorInventario: lista } });
  const X1 = { nro: '77777999', subestacion: 'OMICRON', matricula: 'T1-Q/Q-ZZO', zonaOdt: 'BOLIVAR', zonaInventario: 'ORIENTE' };
  const X2 = { nro: '77777998', subestacion: 'LAMBDA', matricula: 'T1-Q/Q-ZZL', zonaOdt: 'OCCIDENTE', zonaInventario: 'ORIENTE' };
  test('una ODT, parte de las de «otras zonas»: su número, subestación, equipo y las dos zonas, en singular', () => {
    const t = texto(con([X1], 4));
    assert.match(t, /De las 4 ODT en otras zonas, 1 sale por el inventario del generador de Aceite: ODT 77777999 · OMICRON · T1-Q\/Q-ZZO \(informe: Zona Bolívar; inventario: Zona Oriente\)\. El informe de Afinia la pone en una zona de la UT, pero el inventario tiene su equipo en otra zona, donde la UT no factura; por eso no cuenta como pendiente\./);
  });
  test('varias, en plural; si son todas las de «otras zonas», lo dice sin «De las…»', () => {
    const t = texto(con([X1, X2], 2));
    assert.match(t, /Las 2 ODT en otras zonas salen por el inventario del generador de Aceite: ODT 77777999 · OMICRON · T1-Q\/Q-ZZO \(informe: Zona Bolívar; inventario: Zona Oriente\); ODT 77777998 · LAMBDA · T1-Q\/Q-ZZL \(informe: Zona Occidente; inventario: Zona Oriente\)\. El informe de Afinia las pone en una zona de la UT, pero el inventario tiene sus equipos en otra zona, donde la UT no factura; por eso no cuentan como pendientes\./);
    assert.match(texto(con([X1], 1)), /La ODT en otras zonas sale por el inventario del generador de Aceite: ODT 77777999/);
  });
  test('sin la lista (un cálculo viejo, por el caché de 10 minutos) no agrega texto ni rompe', () => {
    const sinLista = { ...CALCULO, resumen: { ...CALCULO.resumen } };
    delete sinLista.resumen.fueraPorInventario;
    assert.doesNotMatch(texto(sinLista), /por el inventario del generador/);
    assert.doesNotMatch(texto(con([], 1)), /por el inventario del generador/);
  });
});

describe('las hojas (dominio puro)', () => {
  test('los datos de prueba ejercen todos los grupos de la pestaña', () => {
    const s = CALCULO.resumen;
    assert.deepEqual([s.facturadas, s.facturadasPorPrevista, s.ejecutadasSinFacturar, s.aMedias, s.sinEjecutar, s.sinReconocer, s.tptsDeFacturadas, s.fueraDeZona],
      [2, 1, 4, 1, 1, 1, 2, 1]);
    assert.equal(s.valorEjecutadas, 3000, '5 equipos (T2 + su TPTZ2, T3, T1 de BETA y el TPTZ3 con su propia ODT) × 200 + 2 subestaciones × 1000');
    assert.equal(s.valorSinEjecutar, 1200);
  });
  test('cuatro hojas, cada una con su encabezado en la PRIMERA fila; filtro en las tablas, no en «Resumen»', () => {
    assert.deepEqual(ARMADO.hojas.map((h) => h.nombre), ['Resumen', 'Actas', 'Equipos facturados', 'Pendientes']);
    for (const h of ARMADO.hojas) {
      assert.deepEqual(h.filas[0], h.columnas.map((c) => c.titulo), h.nombre);
      for (const c of h.columnas) assert.ok(Number.isInteger(c.ancho) && c.ancho >= 8, `${h.nombre}: ancho de «${c.titulo}»`);
      for (const f of h.filas) assert.ok(f.length <= h.columnas.length, `${h.nombre}: ninguna fila pasa de sus columnas`);
    }
    assert.deepEqual(ARMADO.hojas.map((h) => h.filtro), [false, true, true, true]);
  });
  test('«Resumen»: por periodo (del más antiguo al más reciente) actas vigentes, CIDET y CDM por separado, total del mes y estados; las anuladas no suman', () => {
    const h = hoja('Resumen');
    const filas = h.filas.slice(1, 3).map((f) => f.map(valor));
    assert.deepEqual(filas, [
      ['Abril de 2031', '2031-04', 2, 1, 450, 1, 50, 500, 0, 1, 1, 0],
      ['Mayo de 2031', '2031-05', 1, 1, 150, 0, 0, 150, 1, 0, 0, 1]
    ]);
    assert.deepEqual(h.filas[3].map(valor), ['Total', null, 3, 2, 600, 1, 50, 650, 1, 1, 1, 1]);
    // Los MISMOS totales que la pantalla (agruparPorPeriodo, sin las anuladas).
    const pantalla = Object.fromEntries(agruparPorPeriodo(ACTAS).map((g) => [g.periodo, [g.actas.length - g.anuladas, g.total]]));
    for (const f of filas) assert.deepEqual([f[2], f[7]], pantalla[f[1]], f[1]);
    assert.deepEqual(ARMADO.cifras.periodos, [{ periodo: '2031-04', vigentes: 2, cidet: 1, cdm: 1, total: 500 }, { periodo: '2031-05', vigentes: 1, cidet: 1, cdm: 0, total: 150 }]);
    assert.equal(ARMADO.cifras.totalFacturado, 650);
  });
  test('«Resumen»: los pendientes (con el valor estimado y la nota del catálogo) y las fuentes con sus fechas', () => {
    const filas = hoja('Resumen').filas.map((f) => f.map(valor));
    const fila = (t) => filas.find((f) => f[0] === t);
    assert.deepEqual(fila('Pendientes por facturar'), ['Pendientes por facturar', null, 'ODT', 'TPT asociados', 'Valor estimado', 'Nota']);
    assert.deepEqual(fila('Ejecutadas sin facturar').slice(0, 5), ['Ejecutadas sin facturar', null, 4, 1, 3000]);
    assert.deepEqual(fila('Ejecutadas sin facturar · DEP UNO · abril de 2031').slice(0, 5), ['Ejecutadas sin facturar · DEP UNO · abril de 2031', '2031-04', 4, 1, 3000]);
    assert.deepEqual(fila('Facturadas a medias (les falta un acta)').slice(0, 5), ['Facturadas a medias (les falta un acta)', null, 1, 0, null]);
    assert.deepEqual(fila('Sin ejecutar (GENERADA)').slice(0, 5), ['Sin ejecutar (GENERADA)', null, 1, 0, 1200]);
    assert.deepEqual(fila('Sin reconocer (revisar a mano)').slice(0, 3), ['Sin reconocer (revisar a mano)', null, 1]);
    assert.deepEqual(fila('TPT sin facturar de trafos ya facturados').slice(0, 4), ['TPT sin facturar de trafos ya facturados', null, 2, 2]);
    // Las facturadas por su fecha prevista también salen fila por fila en «Pendientes»; la nota de «Resumen» se mantiene.
    assert.deepEqual(fila('Facturadas (para control)'), ['Facturadas (para control)', null, 2, null, null, '1 cuenta por su fecha prevista: revísela en la pestaña.']);
    assert.ok(fila(E.NOTA_ESTIMADO), 'la nota «estimado con el catálogo del contrato»');
    assert.match(E.NOTA_ESTIMADO, /catálogo del contrato/);
    const corte = filas.find((f) => /^La UT CIDET-CDM se factura solo en /.test(f[0] || ''));
    assert.match(corte[0], /10 ODT de la UT en esas zonas en el corte · 1 en otras zonas \(no se factura con la UT\) · 1 en estado NO EJECUTADA \(no se factura\) · 1 TPT asociado sin facturar en las ejecutadas\.$/);
    // Fuentes: la fecha de los datos de ODT como la dice la pantalla; las horas como fechas de Excel (hora de Colombia).
    assert.deepEqual(fila('Fuentes'), ['Fuentes', 'Fecha', 'Detalle']);
    assert.equal(fila('Datos de ODT del (último corte con la UT)')[1], 'un sello inventado');
    const corteFila = hoja('Resumen').filas.find((f) => f[0] === 'Corte de ODT guardado');
    assert.deepEqual(corteFila[1], { v: E.serialDeMs(T0), z: E.FORMATO_FECHA_HORA });
    assert.equal(corteFila[2], 'por Admin Inventado');
    // «Actas registradas leídas el»: un NÚMERO de fecha de Excel (con hora, en la de Colombia), no un texto.
    const leidas = hoja('Resumen').filas.find((f) => f[0] === 'Actas registradas leídas el');
    assert.deepEqual(leidas[1], { v: E.serialDeMs(T0 + 60000), z: E.FORMATO_FECHA_HORA });
    const dl = XLSX.SSF.parse_date_code(leidas[1].v);
    assert.deepEqual([dl.y, dl.m, dl.d, dl.H, dl.M], [2031, 4, 20, 10, 31], '15:31 UTC son las 10:31 en Colombia');
    assert.equal(leidas[2], '3 vigentes · 1 anulada');
    assert.equal(fila('Inventario del generador de Aceite')[1], 'versión 7');
    assert.equal(valor(fila('Excel armado el')[1]), E.serialDeMs(T0 + 120000));
  });
  test('«Actas»: una fila por acta registrada, la anulada marcada y sin «Facturado»; fechas como fechas, quién y cuándo', () => {
    const h = hoja('Actas');
    const filas = objetos(h);
    assert.equal(filas.length, 4);
    // Como la pantalla (agruparPorPeriodo): por periodo y, dentro, por tipo (CDM antes que CIDET), departamento y nombre.
    assert.deepEqual(filas.map((f) => f.Acta), [ACTAS[1], ACTAS[0], ACTAS[3], ACTAS[2]].map((a) => a.nombre));
    const a4 = filas[2];
    assert.deepEqual([a4.Estado, a4['Cuenta en el mes'], a4['Total del acta'], a4['Facturado (sin anuladas)']], ['Anulada', 'No: anulada', 50, null]);
    assert.deepEqual([a4['Último cambio de estado por'], a4['Último cambio de estado el']], ['Otra Admin Inventada', E.serialDeMs(T0 + 3600000)]);
    const a1 = filas[1];
    assert.deepEqual([a1.Periodo, a1.Mes, a1.Tipo, a1.Estado, a1['Cuenta en el mes'], a1.Equipos, a1['Total del acta'], a1['Facturado (sin anuladas)']],
      ['2031-04', 'Abril de 2031', 'CIDET · análisis de aceite', 'Enviada', 'Sí', 3, 450, 450]);
    assert.deepEqual([fechaDe(a1['Servicio desde']), fechaDe(a1['Servicio hasta']), fechaDe(a1['Fecha del acta'])], ['2031-04-01', '2031-04-15', '2031-04-20']);
    assert.deepEqual([a1['Registrada por'], a1['Registrada el'], a1['Último cambio de estado por'], a1['Último cambio de estado el']], ['Admin Inventado', E.serialDeMs(T0), null, null]);
    // La suma de «Facturado (sin anuladas)» es el total general de «Resumen».
    assert.equal(filas.reduce((s, f) => s + (f['Facturado (sin anuladas)'] || 0), 0), 650);
  });
  test('«Equipos facturados»: una fila por equipo de cada acta VIGENTE; la suma de un periodo es el total del mes', () => {
    const filas = objetos(hoja('Equipos facturados'));
    assert.equal(filas.length, 5, 'los 3 + 1 + 1 de las vigentes; los de la anulada no');
    assert.ok(!filas.some((f) => /MAYO 2031$/.test(f.Acta) && /CDM/.test(f.Acta)));
    assert.deepEqual(filas.find((f) => f.Acta === ACTAS[0].nombre), { Periodo: '2031-04', Acta: ACTAS[0].nombre, Tipo: 'CIDET · análisis de aceite', Departamento: 'DEP UNO', 'Matrícula': 'T1-Q/Q-ZZA', OT: '9001', 'Ítems (id×cantidad)': '1×1, 2×1', 'Subtotal del equipo': 150 });
    assert.equal(filas.find((f) => /CDM DEP UNO/.test(f.Acta))['Ítems (id×cantidad)'], '13×1, 9×2, 10×2');
    const suma = (p) => filas.filter((f) => f.Periodo === p).reduce((s, f) => s + f['Subtotal del equipo'], 0);
    assert.deepEqual([suma('2031-04'), suma('2031-05')], [500, 150]);
    assert.equal(ARMADO.cifras.equiposFacturados, 5);
  });
  test('«Pendientes»: una fila por ODT de cada grupo (los mismos de la pantalla) con su columna «Grupo»', () => {
    const filas = objetos(hoja('Pendientes'));
    const G = E.GRUPOS_PENDIENTES;
    const de = (g) => filas.filter((f) => f.Grupo === g);
    assert.deepEqual([de(G.ejecutadas).length, de(G.aMedias).length, de(G.sinEjecutar).length, de(G.sinReconocer).length, de(G.tptsDeFacturadas).length,
      de(G.porPrevista).length], [4, 1, 1, 1, 2, 1]);
    assert.deepEqual(ARMADO.cifras.pendientes, { ejecutadas: 4, aMedias: 1, sinEjecutar: 1, sinReconocer: 1, tptsDeFacturadas: 2, porPrevista: 1 });
    assert.equal(filas.length, ARMADO.cifras.filasPendientes);
    assert.deepEqual(filas.map((f) => f.Grupo), [G.ejecutadas, G.ejecutadas, G.ejecutadas, G.ejecutadas, G.aMedias, G.sinEjecutar, G.sinReconocer,
      G.tptsDeFacturadas, G.tptsDeFacturadas, G.porPrevista], 'el orden de la pantalla; las facturadas por su fecha prevista al final');
    // Las ODT son las de calcularPendientes, grupo por grupo.
    assert.deepEqual(de(G.ejecutadas).map((f) => f.ODT), CALCULO.bloques.flatMap((b) => b.filas.map((x) => x.nro)));
    assert.deepEqual(de(G.aMedias).map((f) => f.ODT), CALCULO.aMedias.map((x) => x.nro));
    const t2 = de(G.ejecutadas)[0];
    assert.deepEqual([t2.Estado, fechaDe(t2.Fecha), t2['Fecha de'], t2['Mes del servicio'], t2.Departamento, t2.Zona, t2['Subestación'], t2['Matrícula'], t2.OT, t2['TPT sin facturar']],
      ['CERRADA', '2031-04-05', 'Ejecución', '2031-04', 'DEP UNO', 'Occidente', 'ALFA', 'T2-Q/Q-ZZA', '9002', 'TPTZ2-ZZA (falta el acta CDM)']);
    const am = de(G.aMedias)[0];
    assert.deepEqual([am['Matrícula'], am['Valor estimado']], ['T1-Q/Q-ZZC', null]);
    assert.match(am.Nota, /^Falta el acta CDM; está en el acta ACTA DE CONCILIACIÓN DEP DOS CIDET MAYO 2031\./);
    const ge = de(G.sinEjecutar)[0];
    assert.deepEqual([fechaDe(ge.Fecha), ge['Fecha de'], ge['Mes del servicio'], ge['Valor estimado']], ['2031-06-02', 'Prevista', '2031-06', 1200]);
    const sr = de(G.sinReconocer)[0];
    assert.deepEqual([sr['Matrícula'], sr['Subestación'], sr.Zona], [null, 'OMEGA', 'Occidente']);
    assert.match(sr.Nota, /^Equipo en la ODT: «NADA RECONOCIBLE»\. No se pudo saber qué equipo es/);
    const tp = de(G.tptsDeFacturadas).find((f) => f.ODT === ODTS[0].nro);
    assert.deepEqual([tp['Matrícula'], tp['TPT sin facturar'], tp['Valor estimado']], ['T1-Q/Q-ZZA', 'TPTZ1-ZZA (falta el acta CDM)', null]);
    assert.match(tp.Nota, /^Su trafo T1-Q\/Q-ZZA está facturado/);
  });
  test('«Pendientes»: un TPT con su PROPIA ODT pendiente sale con « (TPT)» en la matrícula (como la pantalla) y su trafo no lo arrastra', () => {
    const filas = objetos(hoja('Pendientes'));
    const tpt = filas.find((f) => f.ODT === ODTS[9].nro);
    assert.deepEqual([tpt.Grupo, tpt['Matrícula'], tpt['Subestación'], tpt.Departamento, tpt['Mes del servicio'], tpt['TPT sin facturar'], tpt['Valor estimado']],
      [E.GRUPOS_PENDIENTES.ejecutadas, 'TPTZ3-ZZB (TPT)', 'BETA', 'DEP UNO', '2031-04', null, 200]);
    const fila = CALCULO.bloques.flatMap((b) => b.filas).find((x) => x.nro === ODTS[9].nro);
    assert.equal(fila.tipoEquipo, 'tpt', 'el dominio lo reconoce como TPT');
    // Su trafo (T1 de BETA, misma ODT del mes) no lo cuenta dos veces: su columna «TPT sin facturar» queda vacía y la nota lo dice.
    const trafo = filas.find((f) => f['Matrícula'] === 'T1-Q/Q-ZZB');
    assert.equal(trafo['TPT sin facturar'], null);
    assert.match(trafo.Nota, /El TPT TPTZ3-ZZB tiene su propia ODT este mes: va en su fila, no aquí\./);
    // Solo el TPT lleva el sufijo.
    assert.deepEqual(filas.filter((f) => / \(TPT\)$/.test(f['Matrícula'] || '')).map((f) => f.ODT), [ODTS[9].nro]);
  });
  test('«Pendientes»: las facturadas por su fecha PREVISTA (las que la pantalla pone a la vista) con su grupo, sin valor y con su nota', () => {
    const filas = objetos(hoja('Pendientes'));
    const G = E.GRUPOS_PENDIENTES;
    assert.equal(G.porPrevista, 'Facturada por su fecha prevista (revisar)');
    const pp = filas.filter((f) => f.Grupo === G.porPrevista);
    // Las mismas que la pantalla (calcularPendientes: facturadas con porPrevista); la facturada normal NO sale.
    assert.deepEqual(pp.map((f) => f.ODT), CALCULO.facturadas.filter((x) => x.porPrevista).map((x) => x.nro));
    assert.deepEqual(pp.map((f) => f.ODT), [ODTS[10].nro]);
    assert.ok(!filas.some((f) => f.ODT === ODTS[0].nro && f.Grupo === G.porPrevista), 'la facturada por su fecha de ejecución no es pendiente');
    const x = pp[0];
    assert.deepEqual([x.Estado, fechaDe(x.Fecha), x['Fecha de'], x['Mes del servicio'], x.Departamento, x['Subestación'], x['Matrícula'], x.OT, x['TPT sin facturar'], x['Valor estimado']],
      ['CERRADA', '2031-03-30', 'Ejecución', '2031-03', 'DEP UNO', 'ALFA', 'T1-Q/Q-ZZA', '9001', null, null]);
    assert.equal(x.Nota, CALCULO.facturadas.find((f) => f.nro === ODTS[10].nro).nota, 'la nota de la pantalla, tal cual');
    assert.match(x.Nota, /^Facturada en: ACTA DE CONCILIACIÓN DEP UNO CIDET ABRIL 2031 · ACTA DE CONCILIACIÓN CDM DEP UNO ABRIL 2031 \(por su fecha prevista, 05\/04\/2031: su ejecución, 30\/03\/2031, es anterior al servicio del acta; revísela\)$/);
  });
  test('valor estimado por fila: el transporte en la PRIMERA fila de cada subestación; la suma de cada bloque es la de la pantalla', () => {
    const filas = objetos(hoja('Pendientes'));
    const ej = filas.filter((f) => f.Grupo === E.GRUPOS_PENDIENTES.ejecutadas);
    assert.deepEqual(ej.map((f) => f['Valor estimado']), [1400, 200, 1200, 200], 'T2 con su TPT y el transporte de ALFA; T3 solo; T1 de BETA con su transporte; el TPTZ3 solo');
    assert.deepEqual(ej.map((f) => (f.Nota || '').includes(E.NOTA_TRANSPORTE)), [true, false, true, false]);
    for (const b of CALCULO.bloques) {
      const v = E.valoresPorFila([b], new Map(INV.catalogo.map((i) => [i.id, i.precio])));
      assert.equal([...v.values()].reduce((s, x) => s + x.valor, 0), b.valor, `bloque ${b.departamento} ${b.mes}`);
    }
    assert.equal(ej.reduce((s, f) => s + f['Valor estimado'], 0), CALCULO.resumen.valorEjecutadas);
    const ge = filas.filter((f) => f.Grupo === E.GRUPOS_PENDIENTES.sinEjecutar);
    assert.equal(ge.reduce((s, f) => s + f['Valor estimado'], 0), CALCULO.resumen.valorSinEjecutar);
  });
  test('sin todos los ítems en el catálogo: ningún valor y la nota lo dice (como la pantalla)', () => {
    const inv = { ...INV, catalogo: INV.catalogo.filter((i) => i.id !== 11) };
    const r = E.armarHojasActas({ actas: ACTAS, calculo: calcularPendientes({ odts: ODTS, inventario: inv, actas: ACTAS }), inventario: inv, fuentes: FUENTES, ahoraMs: T0 });
    const pend = r.hojas[3];
    assert.ok(pend.filas.slice(1).every((f) => f[col(pend, 'Valor estimado')] == null));
    const res = r.hojas[0].filas.map((f) => f.map(valor));
    assert.ok(res.some((f) => f[0] === E.NOTA_SIN_CATALOGO) && !res.some((f) => f[0] === E.NOTA_ESTIMADO));
    assert.equal(res.find((f) => f[0] === 'Ejecutadas sin facturar')[4], null);
  });
  test('sin actas y sin periodo: la hoja sale con su encabezado; «Sin periodo» va al final', () => {
    const vacio = E.armarHojasActas({ actas: [], calculo: calcularPendientes({ odts: [], inventario: INV, actas: [] }), inventario: INV, ahoraMs: T0 });
    assert.deepEqual(vacio.hojas.slice(1).map((h) => h.filas.length), [1, 1, 1], 'Actas, Equipos y Pendientes: solo el encabezado');
    assert.deepEqual(vacio.hojas[0].filas[0], E.COLUMNAS_RESUMEN.map((c) => c.titulo));
    assert.deepEqual(vacio.hojas[0].filas[1].map(valor), ['Total', null, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'ningún periodo: la fila «Total» va justo bajo el encabezado');
    const raras = [ACTAS[2], { ...ACTAS[0], id: 'x', periodo: 'nada' }];
    assert.deepEqual(E.filasPorPeriodo(raras).filas.map((f) => f[0]), ['Mayo de 2031', 'Sin periodo']);
  });
  test('fechas: aaaa-mm-dd → número de fecha de Excel; milisegundos → fecha y hora de COLOMBIA; el nombre con la fecha de Colombia', () => {
    assert.equal(fechaDe(E.serialDeIso('2031-04-01')), '2031-04-01');
    assert.equal(E.serialDeIso('2031-02-30'), null);
    assert.equal(E.serialDeIso(''), null);
    const d = XLSX.SSF.parse_date_code(E.serialDeMs(T0));
    assert.deepEqual([d.y, d.m, d.d, d.H, d.M], [2031, 4, 20, 10, 30], '15:30 UTC son las 10:30 en Colombia');
    assert.equal(E.serialDeMs(null), null);
    assert.equal(E.nombreArchivoActas(new Date(Date.UTC(2031, 0, 1, 3, 0))), 'Facturacion_UT_CIDET_CDM_2030-12-31.xlsx', 'a las 03:00 UTC aún es el día anterior en Colombia');
    assert.equal(E.nombreArchivoActas(new Date(Date.UTC(2031, 0, 1, 5, 0))), 'Facturacion_UT_CIDET_CDM_2031-01-01.xlsx');
  });
});

describe('el libro (SheetJS de node_modules, escrito y vuelto a leer)', () => {
  /** Lo que se «descarga»: el libro escrito a bytes y vuelto a leer, y su nombre. */
  function capturador() {
    const entregas = [];
    return { entregas, entregar: (X, wb, nombre) => { entregas.push({ nombre, libro: X.read(X.write(wb, { bookType: 'xlsx', type: 'buffer', compression: true }), { cellNF: true, cellStyles: true }) }); } };
  }
  const ahora = () => new Date(T0);
  test('descargarExcelActas: nombre con la fecha, mensaje con las cifras, las cuatro hojas', async () => {
    const c = capturador();
    const r = await U.descargarExcelActas({ actas: ACTAS, calculo: CALCULO, inventario: INV, fuentes: FUENTES, cargarXlsx: () => XLSX, entregar: c.entregar, ahora });
    assert.equal(r.nombre, 'Facturacion_UT_CIDET_CDM_2031-04-20.xlsx');
    assert.equal(r.mensaje, 'Listo: se descargó «Facturacion_UT_CIDET_CDM_2031-04-20.xlsx» con 4 actas registradas (3 vigentes), 5 equipos facturados y 10 filas de pendientes.');
    assert.equal(c.entregas.length, 1);
    assert.deepEqual(c.entregas[0].libro.SheetNames, ['Resumen', 'Actas', 'Equipos facturados', 'Pendientes']);
  });
  test('encabezado en la fila 1, anchos, pesos con formato de pesos, fechas como fechas; filtro en las tablas y no en «Resumen»', async () => {
    const c = capturador();
    await U.descargarExcelActas({ actas: ACTAS, calculo: CALCULO, inventario: INV, fuentes: FUENTES, cargarXlsx: () => XLSX, entregar: c.entregar, ahora });
    const { Sheets } = c.entregas[0].libro;
    const filas = (h) => XLSX.utils.sheet_to_json(Sheets[h], { header: 1, defval: null, raw: true });
    for (const h of ARMADO.hojas) assert.deepEqual(filas(h.nombre)[0], h.columnas.map((x) => x.titulo), h.nombre);
    // Resumen: los totales del mes son NÚMEROS con formato de pesos; la hora de una fuente, fecha con hora.
    const r = Sheets.Resumen;
    assert.deepEqual([r.H2.t, r.H2.v, r.H2.z], ['n', 500, E.FORMATO_PESOS]);
    assert.deepEqual([r.E3.v, r.E3.z, r.H4.v], [150, E.FORMATO_PESOS, 650]);
    const fCorte = filas('Resumen').findIndex((f) => f[0] === 'Corte de ODT guardado');
    const celdaCorte = r[XLSX.utils.encode_cell({ r: fCorte, c: 1 })];
    assert.deepEqual([celdaCorte.t, celdaCorte.z], ['n', E.FORMATO_FECHA_HORA]);
    const fLeidas = filas('Resumen').findIndex((f) => f[0] === 'Actas registradas leídas el');
    const celdaLeidas = r[XLSX.utils.encode_cell({ r: fLeidas, c: 1 })];
    assert.deepEqual([celdaLeidas.t, celdaLeidas.v, celdaLeidas.z], ['n', E.serialDeMs(T0 + 60000), E.FORMATO_FECHA_HORA], 'leída del archivo: fecha de Excel con hora');
    assert.equal(r['!autofilter'], undefined, '«Resumen» es un informe: sin filtro');
    // Actas: fechas como fecha, totales como pesos; el filtro en todo el rango.
    const a = Sheets.Actas;
    assert.deepEqual([a.G2.t, a.G2.z, a.M2.z, a.N2.z, a.P2.z], ['n', E.FORMATO_FECHA, E.FORMATO_PESOS, E.FORMATO_PESOS, E.FORMATO_FECHA_HORA]);
    assert.deepEqual([a.J4.v, a.M4.v, a.N4], ['Anulada', 50, undefined], 'la anulada (fila 4) no tiene «Facturado» (celda vacía)');
    assert.equal(a['!autofilter'].ref, 'A1:R5');
    assert.deepEqual(a['!cols'].map((x) => x.wch), E.COLUMNAS_ACTAS.map((x) => x.ancho));
    assert.equal(Sheets['Equipos facturados']['!autofilter'].ref, 'A1:H6');
    assert.equal(Sheets['Equipos facturados'].H2.z, E.FORMATO_PESOS);
    const p = Sheets.Pendientes;
    assert.equal(p['!autofilter'].ref, 'A1:N11');
    assert.deepEqual([p.D2.t, p.D2.z, p.M2.v, p.M2.z], ['n', E.FORMATO_FECHA, 1400, E.FORMATO_PESOS]);
    assert.equal(typeof p.B2.v, 'string', 'el N.º de ODT como texto (no pierde ceros ni se vuelve número)');
  });
  test('si el lector de Excel no carga: error claro y NO se entrega nada', async () => {
    const c = capturador();
    await assert.rejects(U.descargarExcelActas({ actas: ACTAS, calculo: CALCULO, inventario: INV, cargarXlsx: () => Promise.reject(new Error('red')), entregar: c.entregar, ahora }),
      (e) => e.message === U.TEXTOS_EXCEL_ACTAS.sinLector);
    assert.equal(c.entregas.length, 0);
    assert.equal(U.mensajeDeError(new Error(U.TEXTOS_EXCEL_ACTAS.sinLector)), U.TEXTOS_EXCEL_ACTAS.sinLector);
    assert.equal(U.mensajeDeError(new Error('Algo raro.')), 'No se pudo armar el Excel y no se descargó nada: Algo raro. Vuelva a intentarlo.');
  });
  // Con su propio tiempo máximo: si el reloj se perdiera, la promesa no se resolvería nunca y la prueba debe FALLAR, no colgarse.
  test('cargarSheetJS: si no carga a tiempo (o falla), rechaza con el mensaje del lector, quita el script y deja reintentar', { timeout: 5000 }, async () => {
    const g = globalThis;
    const antes = { window: g.window, document: g.document };
    const puestos = []; const quitados = [];
    g.window = {};
    g.document = { createElement: () => { const s = { remove() { quitados.push(s); } }; return s; }, head: { appendChild: (s) => { puestos.push(s); } } };
    try {
      // 1) No responde: pasado el tiempo máximo, rechaza con el mensaje del lector y quita el script.
      const p1 = U.cargarSheetJS(20);
      assert.equal(U.cargarSheetJS(20), p1, 'mientras carga, una sola promesa (un solo script)');
      await assert.rejects(p1, (e) => e.message === U.TEXTOS_EXCEL_ACTAS.sinLector);
      assert.deepEqual([puestos.length, quitados.length, puestos[0].onload, puestos[0].onerror], [1, 1, null, null], 'el script que no cargó se quita');
      // 2) El siguiente clic lo vuelve a intentar con un script NUEVO (con su SRI); si el CDN falla, igual.
      const p2 = U.cargarSheetJS(20);
      assert.notEqual(p2, p1);
      assert.deepEqual([puestos.length, puestos[1].src, puestos[1].integrity, puestos[1].crossOrigin], [2, U.SHEETJS_URL, U.SHEETJS_SRI, 'anonymous']);
      puestos[1].onerror();
      await assert.rejects(p2, (e) => e.message === U.TEXTOS_EXCEL_ACTAS.sinLector);
      assert.equal(quitados.length, 2);
      // 3) Otro intento que sí carga: da la librería y el reloj ya no quita nada después.
      const p3 = U.cargarSheetJS(20);
      g.window.XLSX = XLSX;
      puestos[2].onload();
      assert.equal(await p3, XLSX);
      await new Promise((r) => { setTimeout(r, 50); });
      assert.equal(quitados.length, 2, 'pasado el tiempo máximo, el script que cargó sigue puesto');
    } finally {
      if (antes.window === undefined) delete g.window; else g.window = antes.window;
      if (antes.document === undefined) delete g.document; else g.document = antes.document;
    }
  });
  test('SheetJS 0.18.5 de cdnjs (la de los generadores) con su huella SRI = la del archivo de node_modules', () => {
    assert.equal(U.SHEETJS_URL, 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js');
    const local = readFileSync(join(RAIZ, 'node_modules', 'xlsx', 'dist', 'xlsx.full.min.js'));
    assert.equal(U.SHEETJS_SRI, 'sha512-' + createHash('sha512').update(local).digest('base64'));
    assert.equal(XLSX.version, '0.18.5');
  });
});

describe('revisión estática (lo que una prueba de ejecución no ve)', () => {
  const dominio = leer('assets', 'js', 'domain', 'facturacion_actas_excel.js');
  const pantalla = leer('assets', 'js', 'ui', 'facturacion', 'actas_excel.js');
  const pestana = leer('assets', 'js', 'ui', 'facturacion', 'actas_cidet.js');
  test('99 §244.9 → 99 §244.10: la explicación de las ODT que salen por el inventario queda en este Excel (de ODT); la pestaña ya no habla de ODT', () => {
    const fn = (js) => { const i = js.indexOf('const textoFueraPorInventario'); return i < 0 ? '' : js.slice(i, js.indexOf('\n};\n', i) + 3); };
    assert.ok(fn(dominio).length > 200, 'la función sigue en el dominio de este Excel (se conserva: nada se borra)');
    assert.equal(fn(pestana), '', '99 §244.10: la pestaña no usa nada del módulo de ODT');
    assert.doesNotMatch(pestana, /fueraPorInventario|calcularPendientes\(/);
  });
  test('archivos NUEVOS a propósito; el dominio es PURO (sin DOM, sin red, sin SheetJS, sin Firebase)', () => {
    for (const t of [dominio, pantalla]) assert.match(t, /Archivo NUEVO a propósito \(L-102 \/ G-006\)/);
    assert.doesNotMatch(sinComentarios(dominio), /\b(document|window|fetch|XLSX|firebase|localStorage)\b|import\(/);
  });
  test('la pantalla: SheetJS con su SRI y crossOrigin, entregada por XLSX.writeFile (sin Blobs propios); nada como HTML', () => {
    const c = sinComentarios(pantalla);
    assert.match(c, /s\.src = SHEETJS_URL; s\.integrity = SHEETJS_SRI; s\.crossOrigin = 'anonymous';/);
    assert.match(c, /XLSX\.writeFile\(wb, nombre, \{ bookType: 'xlsx', compression: true \}\)/);
    // Tiempo máximo de 30 s para cargar SheetJS (con la red caída el botón no se queda en «Preparando…»).
    assert.match(c, /const ESPERA_SHEETJS_MS = 30000;/);
    assert.match(c, /export function cargarSheetJS\(esperaMs = ESPERA_SHEETJS_MS\)/);
    assert.match(c, /reloj = setTimeout\(fallar, esperaMs\);/);
    for (const t of [c, sinComentarios(dominio)]) assert.doesNotMatch(t, /innerHTML|insertAdjacentHTML|outerHTML|createObjectURL|new Blob/);
  });
  // 99 §244.10: la pestaña carga el Excel NUEVO (ui/facturacion/actas_excel_inventario.js, que usa armarLibro y la carga de
  // SheetJS de este archivo); lo de abajo sigue valiendo para el botón, con ese módulo.
  test('la pestaña: botón «Descargar Excel» propio; el módulo por import() al pulsar, en su try/catch; nunca por nombre', () => {
    assert.match(pestana, /el\('button', 'btn btn--ghost btn--sm', 'Descargar Excel', \{ type: 'button', 'data-fa': 'excel', disabled: true, 'aria-describedby': 'faExcelNota' \}\)/);
    assert.match(pestana, /if \(que === 'excel'\) return descargarExcel\(\);/);
    assert.match(pestana, /try \{\s*(?:\/\/[^\n]*\n\s*)?modulo = await import\('\.\/actas_excel_inventario\.js'\);/);
    assert.doesNotMatch(pestana, /from '\.\/actas_excel(?:_inventario)?\.js'/, 'sin import estático: si no carga, la pestaña sigue igual');
    assert.doesNotMatch(sinComentarios(pestana), /innerHTML|insertAdjacentHTML|outerHTML/);
  });
  test('la pestaña: el Excel sale de una FOTO de lo que muestra, solo con pendientes calculados con esa misma lista de actas', () => {
    const f = pestana.slice(pestana.indexOf('async function descargarExcel('));
    assert.ok(f.indexOf('const foto = {') > 0 && f.indexOf('const foto = {') < f.indexOf("await import('./actas_excel_inventario.js')"), 'la foto antes de esperar nada');
    assert.match(f, /modulo\.descargarExcelInventario\(foto\)/);
    assert.match(pestana, /st\.calculoDe = st\.actas;/);
    assert.match(pestana, /if \(!st\.calculo \|\| st\.calculoDe !== st\.actas\) return /);
    for (const fn of ['pintarLista', 'pintarCarga', 'pintarPendientes']) assert.match(pestana, new RegExp(`function ${fn}\\(\\) \\{\\s*pintarExcel\\(\\);`), fn);
    // El resultado se anuncia (región viva) y queda a la vista: role=status si salió, role=alert si falló.
    assert.match(pestana, /st\.excel\.error \? mensaje\('error', st\.excel\.mensaje, 'alert'\) : mensaje\('ok', st\.excel\.mensaje, 'status'\)/);
    assert.match(pestana, /anunciar\(st\.excel\.error \? 'No se pudo descargar el Excel\.' : st\.excel\.mensaje\);/);
  });
  test('la pestaña: al terminar, el foco nunca va a un botón desactivado (si está releyendo, al título de la sección)', () => {
    assert.match(pestana, /id: 'faTituloActas', tabindex: '-1'/);
    assert.match(pestana, /enfocar\(btnExcel\.disabled \? buscar\('#faTituloActas'\) : btnExcel\);/);
    assert.doesNotMatch(pestana, /enfocar\(btnExcel\);/);
  });
  test('la pestaña: el «Listo: se descargó…» se quita cuando cambian los datos (estado, actas guardadas, «Volver a leer»)', () => {
    const cuerpo = (nombre) => { const i = pestana.indexOf(`function ${nombre}(`); assert.ok(i > 0, nombre); return pestana.slice(i, pestana.indexOf('\n  }\n', i)); };
    assert.match(cuerpo('limpiarExcel'), /st\.excel = \{ \.\.\.st\.excel, mensaje: '', error: false \};\s*pintarExcel\(\);/);
    // Al terminar cambiarEstado (después de releer y recalcular, en los dos caminos).
    const ce = cuerpo('cambiarEstado');
    assert.ok(ce.lastIndexOf('limpiarExcel();') > ce.lastIndexOf('recalcular();'), 'cambiarEstado: al terminar');
    // Al guardar actas registradas: en cuanto termina de guardar, antes de releer.
    const gc = cuerpo('guardarCarga');
    assert.ok(gc.indexOf('limpiarExcel();') > gc.indexOf("c.guardando = false;") && gc.indexOf('limpiarExcel();') < gc.indexOf('await recargarActas();'), 'guardarCarga');
    assert.match(cuerpo('recargarTodo'), /limpiarExcel\(\);/);
  });
  test('el CSS no cambió por esto: el botón y sus mensajes usan clases que ya existen', () => {
    const css = leer('assets', 'css', 'facturacion.css');
    for (const clase of ['.fac-nota', '.fac-mensaje--ok', '.fac-mensaje--error', '.fac-acciones .btn']) assert.ok(css.includes(clase), clase);
  });
});
