// Facturación · equipos pendientes por facturar de la UT CIDET-CDM (99 §244): reconocer el equipo del texto libre de la
// ODT, la regla de las zonas, «facturada» por SERVICIO, los grupos, los TPT que arrastra un trafo, el valor estimado y la
// elección del corte. Datos INVENTADOS (inventario, catálogo, actas y ODT con la forma real de la versión 3 del corte).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../assets/js/domain/facturacion_pendientes.js';

const UT = 'UNION TEMPORAL CIDET - CDM';
const INV = {
  catalogo: [{ id: 1, precio: 100 }, { id: 2, precio: 50 }, { id: 9, precio: 10 }, { id: 10, precio: 5 }, { id: 11, precio: 1000 }, { id: 13, precio: 20 }, { id: 3, precio: 7 }],
  ots: [
    { matricula: 'T1-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9001, sn: 'SNX1001' },
    { matricula: 'T2-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9002, sn: 'SNX1002' },
    { matricula: 'T3-Q/Q-ZZA', subestacion: 'ALFA', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9003, sn: 'SNREPETIDA' },
    { matricula: 'T1-Q/Q-ZZB', subestacion: 'BETA ÑANDÚ', departamento: 'DEP UNO', zona: 'OCCIDENTE', ot: 9004, sn: 'SNX1004' },
    { matricula: 'T1-Q/Q-ZZC', subestacion: 'ALFA', departamento: 'DEP DOS', zona: 'BOLIVAR', ot: 9005, sn: 'SNREPETIDA' },
    { matricula: 'T-ZZD01', subestacion: 'DELTA', departamento: 'DEP DOS', zona: 'BOLIVAR', ot: 9006, sn: 'SNX1006' },
    { matricula: 'T-ZZD02', subestacion: 'DELTA', departamento: 'DEP DOS', zona: 'BOLIVAR', ot: 9007, sn: 'SNX1007' },
    { matricula: 'RESPALDO', subestacion: null, departamento: null, zona: null, ot: 9008, sn: '' }
  ],
  tpts: [{ matricula: 'TPTZ1-ZZA', trafo: 'T1-Q/Q-ZZA', serie: 'SNTPT1', kva: 50 }, { matricula: 'TPTZ2-ZZA', trafo: 'T2-Q/Q-ZZA', serie: 'SNTPT2', kva: 50 }]
};
const IND = P.indiceInventario(INV);
const rec = (equipo, subestacion) => { const r = P.reconocerEquipo({ equipo, subestacion }, IND); return r ? [r.equipo.matricula, r.como] : null; };
let n = 0;
/** Una ODT de la versión 3 del corte (13 campos). */
const odt = (x) => ({ nro: String(++n).padStart(8, '7'), empresa: UT, tipo: 'MANTENIMIENTO PREDICTIVO', zona: 'OCCIDENTE', subestacion: 'ALFA', prevista: '2031-04-02', cerrada: '', estado: 'CERRADA', principal: false, azt: '', jefe: '', ejecucion: '2031-04-03', equipo: 'TRANSFORMADOR DE POTENCIA 5 MVA T1Q/QZZA NS.SNX1001', ...x });

describe('la regla de la UT: empresa y zonas', () => {
  test('la empresa se reconoce sin depender de tildes, guiones ni espacios (el catálogo de generadores la escribe con «Ó» y raya)', () => {
    for (const v of [UT, 'UNIÓN TEMPORAL CIDET – CDM', 'Union Temporal  Cidet-Cdm']) assert.ok(P.esEmpresaUt(v), v);
    assert.ok(!P.esEmpresaUt('UNION TEMPORAL OTRA'));
  });
  test('decisión del Ingeniero: se factura en BOLIVAR y OCCIDENTE, no en ORIENTE (fijado aquí: el módulo no escribe los nombres)', () => {
    assert.equal(P.ZONA_SIN_UT, 'ORIENTE');
    assert.deepEqual(P.ZONAS_UT.map((z) => z.value), ['BOLIVAR', 'OCCIDENTE']);
    assert.deepEqual(P.ZONAS_UT.find((z) => z.value === 'OCCIDENTE').departamentos, ['Córdoba', 'Sucre']);
    assert.equal(P.textoZonasUt(), 'la Zona Bolívar y la Zona Occidente (Córdoba y Sucre)');
    assert.ok(P.esZonaUt('Occidente') && P.esZonaUt('BOLIVAR') && !P.esZonaUt('ORIENTE') && !P.esZonaUt(''));
  });
  test('en pantalla, el departamento y la zona con la etiqueta del esquema de SGM (lo guardado no cambia; 2.ª revisión)', () => {
    assert.equal(P.etiquetaDepartamento('CORDOBA'), 'Córdoba');
    assert.equal(P.etiquetaDepartamento('CÓRDOBA'), 'Córdoba');
    assert.equal(P.etiquetaDepartamento('bolivar'), 'Bolívar');
    assert.equal(P.etiquetaDepartamento('DEP FICTICIO'), 'DEP FICTICIO', 'si no está en el esquema, tal cual');
    assert.equal(P.etiquetaDepartamento(''), '');
    assert.equal(P.etiquetaZona('OCCIDENTE'), 'Occidente');
    assert.equal(P.etiquetaZona('BOLIVAR'), 'Bolívar');
    assert.equal(P.etiquetaZona('BOLIVAR / OCCIDENTE'), 'Bolívar / Occidente', 'varias, una por una');
    assert.equal(P.etiquetaZona('ZONA FICTICIA'), 'ZONA FICTICIA');
    assert.equal(P.etiquetaZona(''), '');
  });
});

describe('reconocer el equipo del texto libre «EQUIPO» de la ODT', () => {
  test('(1) por su código: con o sin «/», con espacios de más o en minúsculas', () => {
    assert.deepEqual(rec('TRANSFORMADOR DE POTENCIA 5 MVA T1Q/QZZA NS.SNX1001', 'ALFA'), ['T1-Q/Q-ZZA', 'codigo']);
    assert.deepEqual(rec('transformador de potencia  t2qqzza ns. snx1002', 'ALFA'), ['T2-Q/Q-ZZA', 'codigo']);
    assert.deepEqual(rec('TRANSFORMADOR DE POTENCIA 100 MVA TZZD01 NS.SNX1006', 'DELTA'), ['T-ZZD01', 'codigo']);
    assert.deepEqual(rec('TPT TPTZ1-ZZA', 'ALFA'), ['TPTZ1-ZZA', 'codigo'], 'un TPT también');
  });
  test('(2) por la serie tras «NS.» si el código viene mal escrito, solo si la subestación coincide (series repetidas)', () => {
    assert.deepEqual(rec('TRANSFORAMDOR DE POTENCIA T9X/XZZA NS. SNX1002', 'ALFA'), ['T2-Q/Q-ZZA', 'serie']);
    assert.deepEqual(rec('TRANSFORMADOR NS.SNREPETIDA', 'ALFA (DEP UNO)'), ['T3-Q/Q-ZZA', 'serie'], 'serie repetida: decide la subestación y su departamento');
    assert.equal(rec('TRANSFORMADOR NS.SNX1006', 'OMEGA'), null, 'la serie es de otra subestación: no se adivina');
  });
  test('(3) por la subestación (con la «Ñ» que llega como «Q», y su departamento entre paréntesis) y el número del trafo', () => {
    assert.deepEqual(rec('TRANSFORMADOR DE POTENCIA 30 MVA T3A/MZZA NS.999', 'ALFA (DEP UNO)'), ['T3-Q/Q-ZZA', 'subestacion']);
    assert.deepEqual(rec('TRANSFORMADOR DE POTENCIA 60 MVA T1A/MZZB NS.999', 'BETA QANDU'), ['T1-Q/Q-ZZB', 'subestacion']);
    assert.deepEqual(rec('TRANSFORMADOR DE POTENCIA 1 TQWE01', 'BETA ÑANDÚ'), ['T1-Q/Q-ZZB', 'subestacion'], 'un solo trafo y sin número: ese');
    assert.equal(rec('TRANSFORMADOR DE POTENCIA T7X/XZZA', 'ALFA (DEP UNO)'), null, 'número que no existe');
    assert.equal(rec('TRANSFORMADOR DE POTENCIA SIN CODIGO', 'ALFA'), null, 'varios candidatos: no se adivina');
    assert.equal(rec('TRANSFORMADOR DE POTENCIA SIN CODIGO', 'DELTA'), null, 'dos trafos sin número: no se adivina');
  });
  test('el número del trafo de un código', () => {
    assert.equal(P.numeroTrafo('T12QZZA'), 12);
    assert.equal(P.numeroTrafo('T1AAMZZA'), 1);
    assert.equal(P.numeroTrafo('TPT1ZZA'), null);
    assert.equal(P.numeroTrafo('TRANSFORMADOR'), null);
  });
});

describe('reconocer con la zona de la ODT (1.ª revisión de 99 §244: subestaciones con el mismo nombre en dos zonas)', () => {
  const z = (equipo, subestacion, zona) => { const r = P.reconocerEquipo({ equipo, subestacion, zona }, IND); return r ? [r.equipo.matricula, r.como] : null; };
  test('(2) la serie repetida se decide por la zona de la ODT', () => {
    assert.equal(z('TRANSFORMADOR NS.SNREPETIDA', 'ALFA', ''), null, 'sin zona: dos candidatos, no se adivina');
    assert.deepEqual(z('TRANSFORMADOR NS.SNREPETIDA', 'ALFA', 'BOLIVAR'), ['T1-Q/Q-ZZC', 'serie']);
    assert.deepEqual(z('TRANSFORMADOR NS.SNREPETIDA', 'ALFA', 'Occidente'), ['T3-Q/Q-ZZA', 'serie']);
  });
  test('(3) subestación + número: primero los de la zona de la ODT; uno de OTRA zona nunca se toma', () => {
    assert.equal(z('TRANSFORMADOR T1X/XZZ', 'ALFA', ''), null, 'sin zona: T1 en las dos zonas');
    assert.deepEqual(z('TRANSFORMADOR T1X/XZZ', 'ALFA', 'BOLIVAR'), ['T1-Q/Q-ZZC', 'subestacion']);
    assert.deepEqual(z('TRANSFORMADOR T1X/XZZ', 'ALFA', 'OCCIDENTE'), ['T1-Q/Q-ZZA', 'subestacion']);
    // El caso que la revisión temía: en ESTA zona la subestación solo tiene T1; el T2 es de la otra. Antes de la zona se
    // reconocía con el trafo de la otra zona sin avisar; ahora queda sin reconocer (lo seguro).
    assert.deepEqual(rec('TRANSFORMADOR T2X/XZZ', 'ALFA'), ['T2-Q/Q-ZZA', 'subestacion'], 'control: sin zona hay un solo T2');
    assert.equal(z('TRANSFORMADOR T2X/XZZ', 'ALFA', 'BOLIVAR'), null);
  });
  test('(1) por código no depende de la zona', () => {
    assert.deepEqual(z('T2Q/QZZA', 'ALFA', 'BOLIVAR'), ['T2-Q/Q-ZZA', 'codigo']);
  });
});

describe('calcularPendientes', () => {
  // Cada servicio se cobra en DOS actas (CIDET y CDM). T2 y su TPT solo están en la CIDET: quedan «a medias».
  const ACTA_CIDET = { nombre: 'ACTA FICTICIA CIDET ABRIL', tipo: 'CIDET', estado: 'aprobada', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15',
    equipos: [{ matricula: 'T1-Q/Q-ZZA' }, { matricula: 'TPTZ1-ZZA' }, { matricula: 'T2-Q/Q-ZZA' }, { matricula: 'TPTZ2-ZZA' }, { matricula: 'T1-Q/Q-ZZB' }] };
  const ACTA_CDM = { ...ACTA_CIDET, nombre: 'ACTA FICTICIA CDM ABRIL', tipo: 'CDM', estado: 'enviada',
    equipos: [{ matricula: 'T1-Q/Q-ZZA' }, { matricula: 'TPTZ1-ZZA' }, { matricula: 'T1-Q/Q-ZZB' }] };
  const ANULADA = { ...ACTA_CDM, nombre: 'ACTA ANULADA', estado: 'anulada', equipos: [{ matricula: 'T2-Q/Q-ZZA' }, { matricula: 'TPTZ2-ZZA' }] };
  const o = {
    facturada: odt({}),
    otroMes: odt({ ejecucion: '2031-05-20', prevista: '2031-05-19' }),
    porPrevista: odt({ ejecucion: '2031-03-25', prevista: '2031-04-02' }),
    prevPosterior: odt({ ejecucion: '2031-04-20', prevista: '2031-04-10' }),
    aMedias: odt({ equipo: 'T2Q/QZZA', ejecucion: '2031-04-05' }),
    ejecutada: odt({ estado: 'EJECUTADA', equipo: 'TZZD01', subestacion: 'DELTA', zona: 'BOLIVAR', ejecucion: '2031-05-02' }),
    sinEjecutar: odt({ estado: 'GENERADA', equipo: 'T3Q/QZZA', ejecucion: '', prevista: '2031-06-10' }),
    generadaEnActa: odt({ estado: 'GENERADA', equipo: 'T1Q/QZZB', subestacion: 'BETA QANDU', ejecucion: '', prevista: '2031-04-08' }),
    sinFechaEj: odt({ equipo: 'TZZD02', subestacion: 'DELTA', zona: 'bolivar', ejecucion: '', prevista: '2031-05-07' }),
    sinReconocer: odt({ equipo: 'EQUIPO DESCONOCIDO', subestacion: 'OMEGA' }),
    noEjecutada: odt({ estado: 'NO EJECUTADA' }),
    oriente: odt({ zona: 'ORIENTE' }),
    otraEmpresa: odt({ empresa: 'CONSORCIO FICTICIO' }),
    conTilde: odt({ empresa: 'UNIÓN TEMPORAL CIDET – CDM', equipo: 'T1Q/QZZB', subestacion: 'BETA QANDU', ejecucion: '2031-05-21' })
  };
  const ODTS = Object.values(o);
  const r = P.calcularPendientes({ odts: ODTS, inventario: INV, actas: [ACTA_CIDET, ACTA_CDM, ANULADA] });
  const nros = (xs) => xs.map((x) => x.nro).sort();
  const fila = (xs, x) => xs.find((y) => y.nro === x.nro);

  test('los grupos: facturadas (CIDET y CDM, por servicio), a medias, ejecutadas sin facturar, sin ejecutar, sin reconocer; zonas, estados y empresa', () => {
    assert.deepEqual(nros(r.facturadas), [o.facturada.nro, o.porPrevista.nro].sort());
    assert.deepEqual(nros(r.aMedias), [o.aMedias.nro]);
    assert.deepEqual(nros(r.ejecutadasSinFacturar), [o.otroMes.nro, o.prevPosterior.nro, o.ejecutada.nro, o.sinFechaEj.nro, o.conTilde.nro].sort());
    assert.deepEqual(nros(r.sinEjecutar), [o.sinEjecutar.nro, o.generadaEnActa.nro].sort());
    assert.deepEqual(nros(r.sinReconocer), [o.sinReconocer.nro]);
    const s = r.resumen;
    assert.deepEqual([s.delUt, s.fueraDeZona, s.enZonas, s.facturadas, s.aMedias, s.ejecutadasSinFacturar, s.sinEjecutar, s.sinReconocer], [13, 1, 12, 2, 1, 5, 2, 1]);
    assert.deepEqual([s.facturadasPorPrevista, s.sinEjecutarEnActa], [1, 1]);
    assert.deepEqual(s.otrosEstados, [{ estado: 'NO EJECUTADA', n: 1 }]);
    assert.deepEqual(s.porMes, { '2031-04': 1, '2031-05': 4 });
  });
  test('facturada en: las dos actas; a medias dice cuál falta y en cuál está; un acta anulada no cuenta', () => {
    const f = fila(r.facturadas, o.facturada);
    assert.deepEqual(f.actas, ['ACTA FICTICIA CIDET ABRIL', 'ACTA FICTICIA CDM ABRIL']);
    assert.equal(f.nota, 'Facturada en: ACTA FICTICIA CIDET ABRIL · ACTA FICTICIA CDM ABRIL');
    const m = fila(r.aMedias, o.aMedias);
    assert.deepEqual(m.falta, ['CDM'], 'la CDM que lo traía está anulada');
    assert.equal(m.nota, 'Falta el acta CDM; está en el acta ACTA FICTICIA CIDET ABRIL.');
  });
  test('anular un acta devuelve sus equipos a «a medias» (si la otra sigue vigente) o a pendientes (si no)', () => {
    const anular = (a) => ({ ...a, estado: 'anulada' });
    const sinCidet = P.calcularPendientes({ odts: ODTS, inventario: INV, actas: [anular(ACTA_CIDET), ACTA_CDM] });
    assert.deepEqual(nros(sinCidet.aMedias), [o.facturada.nro, o.porPrevista.nro].sort());
    assert.deepEqual(fila(sinCidet.aMedias, o.facturada).falta, ['CIDET']);
    assert.match(fila(sinCidet.aMedias, o.porPrevista).nota, /^Falta el acta CIDET; está en el acta ACTA FICTICIA CDM ABRIL \(por su fecha prevista/);
    assert.ok(fila(sinCidet.ejecutadasSinFacturar, o.aMedias), 'T2 solo estaba en la CIDET: vuelve a pendientes');
    assert.equal(sinCidet.resumen.facturadas, 0);
    const sinNinguna = P.calcularPendientes({ odts: ODTS, inventario: INV, actas: [anular(ACTA_CIDET), anular(ACTA_CDM)] });
    assert.deepEqual([sinNinguna.resumen.facturadas, sinNinguna.resumen.aMedias, sinNinguna.resumen.ejecutadasSinFacturar], [0, 0, 8]);
    // Control: con las dos vigentes, facturada.
    assert.ok(fila(r.facturadas, o.facturada));
  });
  test('segunda oportunidad por la PREVISTA solo si la ejecución es ANTERIOR al inicio del servicio (posterior al fin: pendiente)', () => {
    const pp = fila(r.facturadas, o.porPrevista);
    assert.equal(pp.porPrevista, true);
    assert.match(pp.nota, /por su fecha prevista, 02\/04\/2031: su ejecución, 25\/03\/2031, es anterior al servicio del acta; revísela/);
    const post = fila(r.ejecutadasSinFacturar, o.prevPosterior);
    assert.ok(post, 'ejecución 20/04 después del fin (15/04) con la prevista dentro: NO se da por facturada');
    assert.equal(post.porPrevista, false);
    assert.equal(fila(r.facturadas, o.facturada).porPrevista, false);
  });
  test('una GENERADA que un acta trae se queda en «Sin ejecutar», con la nota para revisarla', () => {
    const g = fila(r.sinEjecutar, o.generadaEnActa);
    assert.equal(g.nota, 'Está en las actas ACTA FICTICIA CIDET ABRIL · ACTA FICTICIA CDM ABRIL sin estar ejecutada: revísela.');
    const solo = P.calcularPendientes({ odts: [o.generadaEnActa], inventario: INV, actas: [ACTA_CIDET] });
    assert.equal(solo.sinEjecutar[0].nota, 'Está en el acta ACTA FICTICIA CIDET ABRIL sin estar ejecutada: revísela.');
    assert.equal(solo.resumen.facturadas + solo.resumen.aMedias, 0);
    assert.equal(fila(r.sinEjecutar, o.sinEjecutar).nota, '', 'control: la que ningún acta trae, sin nota');
  });
  test('la fecha: la de ejecución; si no la trae, la prevista (con nota); el mes del servicio sale de ella', () => {
    const x = fila(r.ejecutadasSinFacturar, o.sinFechaEj);
    assert.deepEqual([x.fecha, x.deEjecucion, x.mes], ['2031-05-07', false, '2031-05']);
    assert.match(x.nota, /Sin fecha de ejecución: se usó la prevista/);
    const g = fila(r.sinEjecutar, o.sinEjecutar);
    assert.deepEqual([g.fecha, g.deEjecucion, g.estado], ['2031-06-10', false, 'GENERADA']);
  });
  test('un trafo no facturado arrastra sus TPT no facturados EN ESE MISMO SERVICIO (no «en alguna acta»)', () => {
    // TPTZ1 está en las dos actas de ABRIL: para la ODT de MAYO de su trafo sigue sin facturar.
    assert.deepEqual(fila(r.ejecutadasSinFacturar, o.otroMes).tpts, ['TPTZ1-ZZA']);
    assert.deepEqual(fila(r.ejecutadasSinFacturar, o.prevPosterior).tpts, ['TPTZ1-ZZA']);
    // TPTZ2 solo está en la CIDET: va con su trafo a medias, marcado con lo que le falta.
    const m = fila(r.aMedias, o.aMedias);
    assert.deepEqual(m.tpts, ['TPTZ2-ZZA']);
    assert.deepEqual(m.tptsAMedias, [{ matricula: 'TPTZ2-ZZA', falta: ['CDM'] }]);
    assert.deepEqual([r.resumen.tptsSinFacturar, r.resumen.tptsAMedias], [2, 1]);
    // Control: con el TPT en las dos actas de mayo, el trafo de mayo ya no lo arrastra.
    const mayo = (t) => ({ ...ACTA_CIDET, tipo: t, nombre: 'MAYO ' + t, servicioDesde: '2031-05-01', servicioHasta: '2031-05-31', equipos: [{ matricula: 'TPTZ1-ZZA' }] });
    const conMayo = P.calcularPendientes({ odts: [o.otroMes], inventario: INV, actas: [mayo('CIDET'), mayo('CDM')] });
    assert.deepEqual(conMayo.ejecutadasSinFacturar[0].tpts, []);
  });
  test('bloques por departamento y mes, y el valor ESTIMADO (1+2+13+2×(9+10) por equipo; 11 una vez por subestación en el bloque)', () => {
    assert.deepEqual(r.bloques.map((b) => [b.departamento, b.mes, b.filas.length]), [['DEP DOS', '2031-05', 2], ['DEP UNO', '2031-04', 1], ['DEP UNO', '2031-05', 2]]);
    const porEquipo = 100 + 50 + 20 + 2 * (10 + 5);
    assert.equal(P.valorPorEquipo(P.preciosDe(INV.catalogo)), porEquipo);
    assert.deepEqual(r.bloques.map((b) => b.valor), [
      2 * porEquipo + 1000,                 // dos trafos de DELTA, una subestación
      2 * porEquipo + 1000,                 // el de ALFA y su TPT
      (1 + 1) * porEquipo + porEquipo + 2 * 1000   // ALFA (trafo + su TPT) y BETA: dos subestaciones
    ]);
    assert.equal(r.resumen.valorEjecutadas, r.bloques.reduce((s, b) => s + b.valor, 0));
    assert.equal(r.resumen.valorSinEjecutar, 2 * (porEquipo + 1000));
    const sinCat = P.calcularPendientes({ odts: [o.otroMes], inventario: { ...INV, catalogo: [] }, actas: [] });
    assert.equal(sinCat.resumen.valorEjecutadas, null);
    assert.equal(sinCat.resumen.sinCatalogo, true);
  });
  test('el primer y el último día del servicio CUENTAN; el día anterior al inicio y el siguiente al fin, no (2.ª revisión)', () => {
    // La prevista es la misma fecha: así no entra la segunda oportunidad y se mide solo el borde del servicio (01/04–15/04).
    const enDesde = odt({ ejecucion: '2031-04-01', prevista: '2031-04-01' });
    const enHasta = odt({ ejecucion: '2031-04-15', prevista: '2031-04-15' });
    const antes = odt({ ejecucion: '2031-03-31', prevista: '2031-03-31' });
    const despues = odt({ ejecucion: '2031-04-16', prevista: '2031-04-16' });
    const b = P.calcularPendientes({ odts: [enDesde, enHasta, antes, despues], inventario: INV, actas: [ACTA_CIDET, ACTA_CDM] });
    assert.deepEqual(nros(b.facturadas), [enDesde.nro, enHasta.nro].sort(), 'ejecutadas el primer y el último día: facturadas');
    assert.deepEqual(nros(b.ejecutadasSinFacturar), [antes.nro, despues.nro].sort(), 'un día antes o un día después: pendientes');
    // Una GENERADA (sin ejecución) con la prevista en el borde: el acta la trae (se queda en «Sin ejecutar» con su nota).
    const g = P.calcularPendientes({ odts: [odt({ estado: 'GENERADA', ejecucion: '', prevista: '2031-04-15' })], inventario: INV, actas: [ACTA_CIDET] });
    assert.match(g.sinEjecutar[0].nota, /^Está en el acta ACTA FICTICIA CIDET ABRIL sin estar ejecutada/);
  });
  test('ejecutada DESPUÉS del servicio con la prevista dentro: sigue sin facturar, pero la nota dice en qué acta está (2.ª revisión)', () => {
    const post = fila(r.ejecutadasSinFacturar, o.prevPosterior);
    assert.deepEqual(post.despues, ['ACTA FICTICIA CIDET ABRIL', 'ACTA FICTICIA CDM ABRIL']);
    assert.equal(post.nota, 'Está en las actas ACTA FICTICIA CIDET ABRIL (servicio 01/04–15/04) · ACTA FICTICIA CDM ABRIL (servicio 01/04–15/04) por su fecha prevista, pero se ejecutó el 20/04, después del servicio: revise antes de volver a cobrarla.');
    // También la de la empresa con tilde: ejecutada el 21/05 con la prevista (02/04) dentro del servicio de abril.
    assert.deepEqual(fila(r.ejecutadasSinFacturar, o.conTilde).despues, ['ACTA FICTICIA CIDET ABRIL', 'ACTA FICTICIA CDM ABRIL']);
    assert.equal(r.resumen.despuesDelServicio, 2);
    const una = P.calcularPendientes({ odts: [o.prevPosterior], inventario: INV, actas: [ACTA_CIDET] });
    assert.equal(una.ejecutadasSinFacturar[0].nota, 'Está en el acta ACTA FICTICIA CIDET ABRIL (servicio 01/04–15/04) por su fecha prevista, pero se ejecutó el 20/04, después del servicio: revise antes de volver a cobrarla.');
    // Controles: sin acta que traiga su prevista, sin nota; con la prevista fuera del servicio, tampoco.
    assert.deepEqual([fila(r.ejecutadasSinFacturar, o.otroMes).despues, fila(r.ejecutadasSinFacturar, o.otroMes).nota], [[], '']);
    const fuera = P.calcularPendientes({ odts: [odt({ ejecucion: '2031-04-20', prevista: '2031-04-18' })], inventario: INV, actas: [ACTA_CIDET, ACTA_CDM] });
    assert.deepEqual([fuera.ejecutadasSinFacturar[0].nota, fuera.resumen.despuesDelServicio], ['', 0]);
  });
  test('un TPT con su PROPIA ODT en el mes no se arrastra con su trafo: cada matrícula cuenta una vez en el valor (2.ª revisión)', () => {
    const trafo = odt({ ejecucion: '2031-05-20', prevista: '2031-05-20' });
    const tpt = odt({ equipo: 'TPT TPTZ1-ZZA', ejecucion: '2031-05-21', prevista: '2031-05-21' });
    const x = P.calcularPendientes({ odts: [trafo, tpt], inventario: INV, actas: [] });
    const ft = fila(x.ejecutadasSinFacturar, trafo);
    assert.deepEqual([ft.tpts, ft.tptsConFila], [[], ['TPTZ1-ZZA']]);
    assert.equal(ft.nota, 'El TPT TPTZ1-ZZA tiene su propia ODT este mes: va en su fila, no aquí.');
    assert.equal(fila(x.ejecutadasSinFacturar, tpt).tipoEquipo, 'tpt', 'el TPT sale en su fila');
    const porEquipo = 100 + 50 + 20 + 2 * (10 + 5);
    assert.equal(x.bloques.length, 1);
    assert.equal(x.bloques[0].valor, 2 * porEquipo + 1000, 'trafo + TPT una vez cada uno, una subestación');
    assert.equal(x.resumen.tptsSinFacturar, 0);
    // Control: la ODT del TPT es de OTRO mes (otro servicio): el trafo sí lo arrastra en el suyo.
    const otro = P.calcularPendientes({ odts: [trafo, odt({ equipo: 'TPT TPTZ1-ZZA', ejecucion: '2031-06-02', prevista: '2031-06-02' })], inventario: INV, actas: [] });
    assert.deepEqual(fila(otro.ejecutadasSinFacturar, trafo).tpts, ['TPTZ1-ZZA']);
    // También si la fila propia del TPT está «a medias»: el trafo no lo vuelve a arrastrar.
    const soloCidet = { ...ACTA_CIDET, nombre: 'CIDET MAYO', servicioDesde: '2031-05-01', servicioHasta: '2031-05-31', equipos: [{ matricula: 'TPTZ1-ZZA' }] };
    const am = P.calcularPendientes({ odts: [trafo, tpt], inventario: INV, actas: [soloCidet] });
    assert.ok(fila(am.aMedias, tpt));
    assert.deepEqual([fila(am.ejecutadasSinFacturar, trafo).tpts, fila(am.ejecutadasSinFacturar, trafo).tptsAMedias], [[], []]);
  });
  test('los TPT sin facturar de trafos YA facturados salen en su grupo, con la misma regla por servicio y tipo (2.ª revisión)', () => {
    assert.deepEqual([r.tptsDeFacturadas, r.resumen.tptsDeFacturadas], [[], 0], 'control: con sus TPT en las dos actas, vacío');
    const sinTptCdm = { ...ACTA_CDM, equipos: [{ matricula: 'T1-Q/Q-ZZA' }, { matricula: 'T1-Q/Q-ZZB' }] };
    const x = P.calcularPendientes({ odts: [o.facturada], inventario: INV, actas: [ACTA_CIDET, sinTptCdm] });
    assert.deepEqual(nros(x.facturadas), [o.facturada.nro], 'el trafo sigue facturado');
    assert.deepEqual(x.tptsDeFacturadas.map((t) => [t.nro, t.trafo, t.matricula, t.falta, t.actas]), [[o.facturada.nro, 'T1-Q/Q-ZZA', 'TPTZ1-ZZA', ['CDM'], ['ACTA FICTICIA CIDET ABRIL']]]);
    assert.equal(x.tptsDeFacturadas[0].nota, 'Su trafo T1-Q/Q-ZZA está facturado (ACTA FICTICIA CIDET ABRIL · ACTA FICTICIA CDM ABRIL), pero a este TPT le falta el acta CDM de ese servicio (está en el acta ACTA FICTICIA CIDET ABRIL): revise si se quitó por error.');
    assert.equal(x.resumen.tptsDeFacturadas, 1);
    const sinTpt = { ...ACTA_CIDET, equipos: [{ matricula: 'T1-Q/Q-ZZA' }] };
    const y = P.calcularPendientes({ odts: [o.facturada], inventario: INV, actas: [sinTpt, sinTptCdm] });
    assert.deepEqual(y.tptsDeFacturadas[0].falta, ['CIDET', 'CDM']);
    assert.match(y.tptsDeFacturadas[0].nota, /pero este TPT no está en ningún acta de ese servicio: revise si se quitó del acta por error\.$/);
    // Por SERVICIO: el TPT en las actas de OTRO mes no cubre al trafo facturado en abril.
    const mayo = (t) => ({ ...ACTA_CIDET, tipo: t, nombre: 'MAYO ' + t, servicioDesde: '2031-05-01', servicioHasta: '2031-05-31', equipos: [{ matricula: 'TPTZ1-ZZA' }] });
    assert.equal(P.calcularPendientes({ odts: [o.facturada], inventario: INV, actas: [sinTpt, sinTptCdm, mayo('CIDET'), mayo('CDM')] }).tptsDeFacturadas.length, 1);
    // Con su propia ODT ese mes, el TPT ya tiene su fila: no se repite aquí.
    const propia = odt({ equipo: 'TPT TPTZ1-ZZA', ejecucion: '2031-04-04', prevista: '2031-04-04' });
    const z = P.calcularPendientes({ odts: [o.facturada, propia], inventario: INV, actas: [sinTpt, sinTptCdm] });
    assert.deepEqual([z.tptsDeFacturadas.length, nros(z.ejecutadasSinFacturar)], [0, [propia.nro]]);
  });
  test('sin inventario nada se reconoce (y no se pinta como facturado)', () => {
    const v = P.calcularPendientes({ odts: [o.facturada], inventario: null, actas: [ACTA_CIDET, ACTA_CDM] });
    assert.equal(v.resumen.sinReconocer, 1);
    assert.equal(v.resumen.facturadas, 0);
  });
});

describe('la zona la decide el inventario del contrato, en un solo sentido (99 §244.9)', () => {
  // Inventario INVENTADO: equipos que el contrato tiene en la zona sin UT (por su valor y por su etiqueta), uno sin zona,
  // uno con una zona que el esquema no conoce, y un TPT cuyo trafo está en la zona sin UT.
  const INV2 = { ...INV,
    ots: [...INV.ots,
      { matricula: 'T1-Q/Q-ZZO', subestacion: 'OMICRON', departamento: 'DEP DOS', zona: P.ZONA_SIN_UT, ot: 9010, sn: 'SNX1010' },
      { matricula: 'T1-Q/Q-ZZL', subestacion: 'LAMBDA', departamento: 'DEP DOS', zona: 'Oriente', ot: 9011, sn: 'SNX1011' },
      { matricula: 'T1-Q/Q-ZZS', subestacion: 'SIGMA', departamento: 'DEP DOS', zona: '', ot: 9012, sn: 'SNX1012' },
      { matricula: 'T1-Q/Q-ZZX', subestacion: 'XI', departamento: 'DEP DOS', zona: 'ZONA INVENTADA', ot: 9013, sn: 'SNX1013' }],
    tpts: [...INV.tpts, { matricula: 'TPTZ1-ZZO', trafo: 'T1-Q/Q-ZZO', serie: 'SNTPT9', kva: 50 }] };
  const q = {
    ejecutada: odt({ zona: 'BOLIVAR', subestacion: 'OMICRON', equipo: 'TRANSFORMADOR T1Q/QZZO NS.SNX1010' }),
    generada: odt({ zona: 'BOLIVAR', subestacion: 'OMICRON', equipo: 'T1Q/QZZO', estado: 'GENERADA', ejecucion: '' }),
    noEjecutada: odt({ zona: 'OCCIDENTE', subestacion: 'OMICRON', equipo: 'T1Q/QZZO', estado: 'NO EJECUTADA' }),
    tptPropio: odt({ zona: 'OCCIDENTE', subestacion: 'OMICRON', equipo: 'TPTZ1ZZO' }),
    porEtiqueta: odt({ zona: 'BOLIVAR', subestacion: 'LAMBDA', equipo: 'T1Q/QZZL' }),
    sinZona: odt({ zona: 'BOLIVAR', subestacion: 'SIGMA', equipo: 'T1Q/QZZS' }),
    zonaRara: odt({ zona: 'BOLIVAR', subestacion: 'XI', equipo: 'T1Q/QZZX' }),
    otraZonaUt: odt({ zona: 'BOLIVAR', equipo: 'T2Q/QZZA' }),
    informeSinUt: odt({ zona: P.ZONA_SIN_UT, equipo: 'T1Q/QZZA' }),
    sinReconocer: odt({ zona: 'BOLIVAR', subestacion: 'OMEGA', equipo: 'EQUIPO DESCONOCIDO' }),
    // Creada de ÚLTIMA pero con el número más bajo (la lista va ordenada por número) y con la subestación escrita distinto
    // en la ODT (la lista lleva la del inventario).
    ultimaConNumeroBajo: odt({ nro: '10000000', zona: 'OCCIDENTE', subestacion: 'OMICRON (DEP DOS)', equipo: 'T1Q/QZZO' })
  };
  const r = P.calcularPendientes({ odts: Object.values(q), inventario: INV2, actas: [] });
  const s = r.resumen;
  const todas = [...r.ejecutadasSinFacturar, ...r.aMedias, ...r.sinEjecutar, ...r.sinReconocer, ...r.facturadas].map((f) => f.nro);
  const fuera = [q.ejecutada, q.generada, q.noEjecutada, q.tptPropio, q.porEtiqueta, q.ultimaConNumeroBajo].map((x) => x.nro).sort();

  test('el inventario la pone en la zona sin UT: sale de TODOS los grupos (también GENERADA, NO EJECUTADA y el TPT por su trafo)', () => {
    assert.deepEqual(s.fueraPorInventario.map((x) => x.nro), fuera, 'en la lista nueva, ordenada por número');
    for (const n of fuera) assert.ok(!todas.includes(n), `${n} no está en ningún grupo`);
    assert.deepEqual(s.otrosEstados, [], 'la NO EJECUTADA de la zona sin UT no cuenta entre «otros estados»');
    const x = s.fueraPorInventario.find((y) => y.nro === q.ejecutada.nro);
    assert.deepEqual(x, { nro: q.ejecutada.nro, subestacion: 'OMICRON', matricula: 'T1-Q/Q-ZZO', zonaOdt: 'BOLIVAR', zonaInventario: P.ZONA_SIN_UT });
    assert.equal(s.fueraPorInventario.find((y) => y.nro === q.tptPropio.nro).matricula, 'TPTZ1-ZZO');
    assert.equal(s.fueraPorInventario[0].nro, '10000000', 'la creada de última va primero: ordenada por número');
    assert.equal(s.fueraPorInventario[0].subestacion, 'OMICRON', 'la subestación del inventario, no la de la ODT');
  });
  test('un solo sentido: lo que el informe pone fuera sigue fuera (sin lista); sin zona, zona desconocida u otra zona de la UT: sigue la ODT', () => {
    assert.ok(!s.fueraPorInventario.some((x) => x.nro === q.informeSinUt.nro));
    assert.deepEqual(r.ejecutadasSinFacturar.map((f) => f.nro).sort(), [q.sinZona.nro, q.zonaRara.nro, q.otraZonaUt.nro].sort());
    assert.deepEqual(r.sinReconocer.map((f) => f.nro), [q.sinReconocer.nro]);
  });
  test('las cuentas cierran: delUt = fueraDeZona + enZonas; enZonas = lo que queda en los grupos', () => {
    assert.deepEqual([s.delUt, s.fueraDeZona, s.enZonas], [11, 7, 4]);
    assert.equal(s.delUt, s.fueraDeZona + s.enZonas);
    assert.equal(s.enZonas, todas.length);
  });
  test('sin equipos en la zona sin UT, el cálculo de siempre no cambia (la lista va vacía)', () => {
    const base = P.calcularPendientes({ odts: [odt({}), odt({ zona: 'ORIENTE' })], inventario: INV, actas: [] }).resumen;
    assert.deepEqual([base.delUt, base.fueraDeZona, base.enZonas, base.fueraPorInventario], [2, 1, 1, []]);
  });
});

describe('el corte de ODT: el último con la UT, versión 3 y completo', () => {
  const c = (id, fechaDatos, creadoEnMs, empresas, version = 3) => ({ id, fechaDatos, creadoEnMs, version, porEmpresa: empresas.map((clave) => ({ clave, total: 1 })) });
  test('elige el de datos más recientes entre los que tienen ODT de la UT', () => {
    const cortes = [c('a', '2031-04-01T10:00:00', 5, [UT]), c('b', '2031-04-03T10:00:00', 1, ['OTRA']), c('c', '2031-04-02T10:00:00', 9, ['UNIÓN TEMPORAL CIDET – CDM', 'OTRA'])];
    assert.equal(P.elegirCorteUt(cortes).id, 'c');
    assert.equal(P.elegirCorteUt([c('b', '2031-04-03T10:00:00', 1, ['OTRA'])]), null);
    assert.equal(P.elegirCorteUt([]), null);
  });
  test('un corte de la versión 2 o incompleto no sirve: se avisa y no se calcula', () => {
    assert.deepEqual(P.revisarCorte({ corte: c('a', 'x', 1, [UT]), completo: true }), { ok: true, motivo: '' });
    assert.match(P.revisarCorte({ corte: c('a', 'x', 1, [UT], 2), completo: true }).motivo, /antes de que se guardaran la fecha de ejecución y el equipo/);
    assert.match(P.revisarCorte({ corte: c('a', 'x', 1, [UT]), completo: false }).motivo, /incompleto/);
    assert.equal(P.revisarCorte(null).ok, false);
  });
});
