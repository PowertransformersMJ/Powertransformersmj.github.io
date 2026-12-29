// Mantenimiento OLTC (dominio y tablero puros). Datos INVENTADOS (repo público): ninguna serie, matrícula ni persona real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { leerListadoOltc, estadoDe, vencimientoDe, operacionesDe, prepararLectura, condicionDe, resumirOltc, avisosOltc,
  valoresFiltro, cumpleFiltros, contarOpciones, SIN_DATO, aplicarMantenimientos, prepararMantenimiento } from '../assets/js/domain/mantenimiento_oltc.js';
import { pintarOltc } from '../assets/js/ui/mantenimiento-oltc/tablero.js';
import { formularioHtml, formularioLecturaHtml } from '../assets/js/ui/mantenimiento-oltc/registro.js';

const CAB = ['SERIE', 'SUBESTACION', 'ZONA', 'MATRICULA', 'MARCA', 'TIPO', 'CONEXIÓN', 'AMPACIDAD (A)', 'NUMERO DE POSICIONES', 'CONMUTACION', 'AÑO DE FABRICACION',
  'TIEMPO EN SERVICIO', 'REQUIERE MANTENIMIENTO', 'ULTIMO MANTENIMIENTO', 'ALIADO EJECUTANTE', 'ESTADO MANDO MOTOR', 'FOTOS', 'ING DE MANTENIMIENTO', 'NUMERO DE OPERACIONES', 'CONDICION', 'OBSERVACION'];
const f = (o) => CAB.map((c) => o[c] ?? null);
const filas = () => [CAB,
  f({ SERIE: 900001, SUBESTACION: 'FICTICIA UNO', ZONA: 'BOLIVAR', MATRICULA: 'T1-A/M-FIC', MARCA: 'MR', CONMUTACION: 'VACUTAP', 'AÑO DE FABRICACION': 2020, 'REQUIERE MANTENIMIENTO': 'NO', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 'F900002', SUBESTACION: 'FICTICIA UNO', ZONA: 'BOLIVAR', MATRICULA: 'T2-A/M-FIC', MARCA: 'ABB', CONMUTACION: 'OILTAP', 'AÑO DE FABRICACION': 1990, 'REQUIERE MANTENIMIENTO': 'SI', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 'POR CONFIRMAR', SUBESTACION: 'FICTICIA DOS', ZONA: 'ORIENTE', MATRICULA: 'T1-M/M-FID', MARCA: 'MR', CONMUTACION: 'OILTAP', 'AÑO DE FABRICACION': 1985, 'REQUIERE MANTENIMIENTO': 'SI', 'ULTIMO MANTENIMIENTO': 2023, 'ALIADO EJECUTANTE': 'ALIADO <b>', 'ESTADO MANDO MOTOR': 'NO OPERATIVO', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 900004, SUBESTACION: 'FICTICIA DOS', ZONA: 'OCCIDENTE', MATRICULA: 'T3-A/M-FID', CONDICION: 'EN SERVICIO' }),
  f({ SERIE: 900005, SUBESTACION: 'FICTICIA DOS', ZONA: 'ORIENTE', MATRICULA: 'BACK UP', 'AÑO DE FABRICACION': 1980, 'REQUIERE MANTENIMIENTO': 'SI' }),
  CAB.map(() => null)];
const libro = () => leerListadoOltc({ Otra: [['nada']], Hoja1: filas() });

describe('Mantenimiento OLTC · lectura', () => {
  test('encuentra la hoja por sus encabezados y salta las filas vacías', () => {
    const l = libro();
    assert.equal(l.hoja, 'Hoja1'); assert.equal(l.registros.length, 5);
    assert.equal(l.registros[0].serie, '900001'); assert.equal(l.registros[0].fila, 2); assert.equal(l.registros[0].anio, 2020);
    assert.equal(l.registros[2].serie, '', '«POR CONFIRMAR» es serie que falta');
  });
  test('un Excel que no es el listado se rechaza', () => assert.throws(() => leerListadoOltc({ H: [['SERIE', 'ZONA']] }), /No se encontró/));
  test('sin undefined (Firestore los rechaza)', () => {
    for (const r of libro().registros) for (const [k, v] of Object.entries(r)) assert.notEqual(v, undefined, k);
  });
  test('sin columna CONDICION la condición sale de la matrícula', () => {
    assert.equal(condicionDe('', 'BACK UP'), 'RESPALDO'); assert.equal(condicionDe('', 'MOVIL X'), 'MOVIL');
    assert.equal(condicionDe('', 'T1-A/M-FIC'), 'EN SERVICIO'); assert.equal(condicionDe('FUERA DE LA POSICION', 'POR CONFIRMAR'), 'FUERA DE LA POSICION');
    assert.equal(condicionDe('Móvil', 'T1'), 'MOVIL');
  });
});

describe('Mantenimiento OLTC · indicadores', () => {
  const A = (o) => ({ conmutacion: 'OILTAP', ...o }); const V = (o) => ({ conmutacion: 'VACUTAP', ...o }); const HOY = '2026-12-28';
  const l = (fecha, operaciones, contadorNuevo = false) => ({ fecha, operaciones, contadorNuevo });
  test('OILTAP: 7 años desde el último mantenimiento o, si no hay, desde la fabricación', () => {
    assert.equal(estadoDe(A({ anio: 2019 }), HOY), 'vencido'); assert.equal(estadoDe(A({ anio: 2020 }), HOY), 'proximo'); assert.equal(estadoDe(A({ anio: 2021 }), HOY), 'al-dia');
    assert.equal(estadoDe(A({ anio: 1980, ultimo: 2021 }), HOY), 'al-dia'); assert.equal(estadoDe(A({ anio: null }), HOY), 'sin-dato'); assert.equal(estadoDe({ anio: 1980 }, HOY), 'sin-dato');
    const f = A({ anio: 1980, ultimo: 2019, fechaUltimo: '2019-12-28' });
    assert.equal(vencimientoDe(f, HOY).vence, '2026-12-28'); assert.equal(estadoDe(f, HOY), 'vencido'); assert.equal(estadoDe(f, '2026-12-27'), 'proximo');
    assert.equal(vencimientoDe(A({ ultimo: 2024, fechaUltimo: '2024-02-29' }), HOY).vence, '2031-02-28');
  });
  test('OILTAP: las 100.000 operaciones lo vencen aunque no cumpla los años', () => {
    const e = (n) => estadoDe(A({ anio: 2023, lecturas: [l('2026-01-01', n)] }), HOY);
    assert.equal(e(99999), 'al-dia'); assert.equal(e(100000), 'vencido'); assert.equal(vencimientoDe(A({ anio: 2023, lecturas: [l('2026-01-01', 100000)] }), HOY).porOperaciones, true);
    assert.equal(estadoDe(A({ anio: 1990, lecturas: [l('2026-01-01', 5)] }), HOY), 'vencido', 'pocas operaciones no quitan el plazo');
  });
  test('VACUTAP: sin plazo en años; sin lectura no se supone', () => {
    assert.equal(estadoDe(V({ anio: 1990 }), HOY), 'contador'); assert.equal(vencimientoDe(V({ anio: 1990 }), HOY).vence, '');
    assert.equal(estadoDe(V({ anio: 1990, lecturas: [l('2026-01-01', 299999)] }), HOY), 'al-dia'); assert.equal(estadoDe(V({ anio: 2023, lecturas: [l('2026-01-01', 300000)] }), HOY), 'vencido');
    assert.equal(estadoDe(V({ ultimo: 2022, lecturas: [l('2026-01-01', 350000)] }), HOY), 'contador', 'el total no dice cuántas van desde el mantenimiento');
  });
  test('operaciones desde el mantenimiento: exactas con lectura de ese día; si no, un rango', () => {
    const m = { ultimo: 2025, fechaUltimo: '2025-03-01' }; const o = (r) => operacionesDe(r);
    assert.deepEqual(o({ ...m, lecturas: [l('2026-06-01', 90000), l('2025-03-01', 80000)] }), { min: 10000, max: 10000, exacta: true });
    assert.deepEqual(o({ ...m, lecturas: [l('2025-06-01', 82000), l('2026-06-01', 90000)] }), { min: 8000, max: 90000, exacta: false });
    assert.deepEqual(o({ ...m, lecturas: [l('2024-06-01', 82000)] }), { min: null, max: null, exacta: false });
    assert.deepEqual(o({ ...m, lecturas: [l('2025-03-01', 80000), l('2026-01-01', 500, true), l('2026-06-01', 900)] }), { min: 900, max: 900, exacta: true });
    assert.deepEqual(o({ lecturas: [l('2026-01-01', 500, true)] }), { min: 500, max: null, exacta: false }, 'contador nuevo: lo anterior no se sabe');
    assert.deepEqual(o({ ultimo: 2022, operaciones: 400 }), { min: null, max: 400, exacta: false }); assert.deepEqual(o({}), { min: null, max: null, exacta: false });
  });
  test('el resumen cuenta solo lo que está en servicio y los estados suman el total', () => {
    const s = resumirOltc(libro(), HOY);
    assert.equal(s.total, 5); assert.equal(s.enServicio, 4); assert.equal(s.condiciones.RESPALDO, 1);
    assert.deepEqual(s.estados, { vencido: 1, proximo: 0, 'al-dia': 1, contador: 1, 'sin-dato': 1 });
    assert.equal(Object.values(s.estados).reduce((a, b) => a + b, 0), s.enServicio);
    assert.equal(s.porZona.reduce((a, z) => a + z.total, 0), s.enServicio);
    assert.equal(s.vencidos.length, 1); assert.equal(s.conMantenimiento, 1); assert.deepEqual(s.porAnio, [[2030, 1]]); assert.equal(s.mandoMalo.length, 1);
    assert.deepEqual(resumirOltc({ registros: [] }, HOY).porAnio, []);
  });
  test('avisos: serie que falta, sin año, y mantenido que el Excel aún marca SI', () => {
    const a = avisosOltc(libro()).join('\n');
    assert.match(a, /1 en servicio sin serie del OLTC: T1-M\/M-FID/); assert.match(a, /sin año de fabricación: T3-A\/M-FID/); assert.match(a, /aún dice que lo requiere: T1-M\/M-FID/);
  });
  test('avisa la matrícula repetida entre los que están en servicio, no los «BACK UP»', () => {
    const l = libro(); l.registros.push({ ...l.registros[0], serie: '900009' }, { ...l.registros[4], serie: '900010' });
    const a = avisosOltc(l).join('\n'); assert.match(a, /T1-A\/M-FIC está en 2 renglones/); assert.doesNotMatch(a, /BACK UP está/);
  });
});

describe('Mantenimiento OLTC · tablero', () => {
  test('una tarjeta por renglón y el texto del Excel sale escapado', () => {
    const h = pintarOltc(libro(), '2026-12-28');
    assert.equal((h.match(/data-q="/g) || []).length, 5); assert.ok(!h.includes('ALIADO <b>')); assert.ok(!/undefined|NaN/.test(h));
  });
});

describe('Mantenimiento OLTC · filtros', () => {
  const vals = () => libro().registros.map((r) => valoresFiltro(r, '2026-12-28'));
  const cuantos = (filtros) => vals().filter((v) => cumpleFiltros(v, filtros)).length;
  test('cada tarjeta y cada detalle filtran justo el número que muestran', () => {
    const h = pintarOltc(libro(), '2026-12-28'); const s = resumirOltc(libro(), '2026-12-28');
    const des = (t) => JSON.parse(t.replace(/&quot;/g, '"').replace(/&#34;/g, '"'));
    const kpis = [...h.matchAll(/oltc-kpi-b"[^>]*data-poner="([^"]+)"><span class="bit-k-l">[^<]*<\/span><span class="bit-k-v">(\d+)</g)];
    assert.equal(kpis.length, 7);
    for (const [, f, n] of kpis) assert.equal(cuantos(des(f)), Number(n), f);
    const det = [...h.matchAll(/oltc-det"[^>]*data-poner="([^"]+)">([^<]*)</g)];
    assert.equal(det.length, s.porZona.length + 1 + 3);
    for (const [, f, t] of det) assert.equal(cuantos(des(f)), Number(/zona|ZONA/.test(f) ? /(\d+)$/.exec(t)[1] : /^(\d+)/.exec(t)[1]), t);
  });
  test('los filtros se combinan y lo vacío se puede buscar como «sin dato»', () => {
    assert.equal(cuantos({}), 5); assert.equal(cuantos({ marca: 'MR' }), 2); assert.equal(cuantos({ marca: 'MR', zona: 'ORIENTE' }), 1);
    assert.equal(cuantos({ anio: SIN_DATO }), 1); assert.equal(cuantos({ cond: 'FUERA' }), 1); assert.equal(cuantos({ estado: 'vencido', cond: 'EN SERVICIO' }), 1);
  });
  test('el número de cada opción es el que queda al elegirla con los demás filtros puestos', () => {
    const puestos = { zona: 'ORIENTE' };
    for (const k of ['marca', 'estado', 'cond', 'anio', 'zona']) for (const [op, n] of contarOpciones(vals(), puestos, k)) assert.equal(cuantos({ ...puestos, [k]: op }), n, `${k}=${op}`);
  });
  test('una columna sin datos no ofrece filtro', () => {
    const h = pintarOltc(libro(), '2026-12-28');
    assert.ok(!h.includes('data-filtro="operaciones"')); assert.ok(h.includes('data-filtro="aliado"'));
  });
});

describe('Mantenimiento OLTC · mantenimientos registrados', () => {
  const eq = (i) => { const r = libro().registros[i]; return { serie: r.serie, matricula: r.matricula, subestacion: r.subestacion }; };
  const m = (i, fecha, extra = {}) => ({ id: `m${i}${fecha}`, equipo: eq(i), fecha, aliado: 'ALIADO X', ingeniero: 'PERSONA FICTICIA', tipo: 'mantenimiento', numero: '', observacion: '', ...extra });
  test('un mantenimiento pasa el equipo de «vencido» a «al día» y los estados siguen sumando', () => {
    const l = aplicarMantenimientos(libro(), [m(1, '2026-03-04')]); const s = resumirOltc(l, '2026-12-28');
    assert.deepEqual(s.estados, { vencido: 0, proximo: 0, 'al-dia': 2, contador: 1, 'sin-dato': 1 });
    assert.equal(l.registros[1].ultimo, 2026); assert.equal(l.registros[1].fechaUltimo, '2026-03-04'); assert.equal(l.registros[1].aliado, 'ALIADO X');
    assert.equal(libro().registros[1].ultimo, null, 'la carga no se modifica');
  });
  test('el anterior del Excel queda en el historial; el mismo año no se duplica; uno más viejo no lo reemplaza', () => {
    const h = (f) => aplicarMantenimientos(libro(), [m(2, f)]).registros[2];
    assert.deepEqual(h('2025-05-10').historial.map((x) => x.anio), [2025, 2023]); assert.equal(h('2025-05-10').ultimo, 2025);
    assert.deepEqual(h('2023-05-10').historial.map((x) => x.fecha), ['2023-05-10']);
    assert.equal(h('2020-01-01').ultimo, 2023); assert.equal(h('2020-01-01').fechaUltimo, undefined); assert.equal(h('2020-01-01').historial.length, 2);
  });
  test('«otro trabajo» se ve pero no cuenta; lo anulado ni cuenta ni sale en el historial', () => {
    const l = aplicarMantenimientos(libro(), [m(1, '2026-03-04', { tipo: 'otro' }), m(1, '2026-04-04', { anulado: { motivo: 'x' } })]);
    assert.equal(l.registros[1].ultimo, null); assert.equal(l.registros[1].historial.length, 1);
  });
  test('sigue a la serie si el equipo cambia de posición y no se pega al que ocupa su sitio', () => {
    const l = libro(); l.registros[0].serie = 'NUEVA'; l.registros[1].matricula = 'T9';
    const r = aplicarMantenimientos(l, [m(0, '2026-01-01'), m(1, '2026-01-01')]);
    assert.equal(r.registros[0].ultimo, null); assert.equal(r.registros[1].ultimo, 2026); assert.equal(r.sinEquipo.length, 1);
    assert.match(avisosOltc(r).join('\n'), /1 mantenimiento registrado no tiene su equipo/);
  });
  test('sin serie se compara matrícula y subestación', () => assert.equal(aplicarMantenimientos(libro(), [m(2, '2026-01-01')]).registros[2].ultimo, 2026));
  test('el aviso de «el Excel aún dice que lo requiere» no sale para lo registrado aquí', () => assert.doesNotMatch(avisosOltc(aplicarMantenimientos(libro(), [m(2, '2026-01-01')])).join('\n'), /aún dice/));
  test('el formulario exige equipo, fecha real y no futura, aliado, ingeniero y tipo, y no repite', () => {
    const r = libro().registros[1]; const b = { fecha: '2026-03-04', aliado: ' aliado x ', ingeniero: 'José Ficticio', tipo: 'mayor', numero: '12', observacion: '' };
    const p = (x, e = r, ya = []) => prepararMantenimiento({ ...b, ...x }, e, '2026-12-28', ya);
    assert.match(p({}, null).error, /equipo/); assert.match(p({ fecha: '' }).error, /fecha/); assert.match(p({ fecha: '2026-02-31' }).error, /fecha/);
    assert.match(p({ fecha: '2026-12-29' }).error, /posterior/); assert.match(p({ aliado: ' ' }).error, /aliado/); assert.match(p({ ingeniero: '' }).error, /ingeniero/); assert.match(p({ tipo: 'toString' }).error, /tipo/);
    const { datos } = p({}); assert.equal(datos.aliado, 'ALIADO X'); assert.equal(datos.ingeniero, 'JOSE FICTICIO'); assert.deepEqual(datos.equipo, eq(1));
    assert.match(p({}, r, [datos]).error, /ya tiene/); assert.ok(p({}, r, [{ ...datos, anulado: {} }]).datos);
  });
  test('pantalla: solo el admin ve registrar y anular, y lo escrito sale escapado', () => {
    const ms = [m(2, '2026-01-01', { observacion: '<img src=x>', numero: '<b>' })]; const l = aplicarMantenimientos(libro(), ms);
    const a = pintarOltc(l, '2026-12-28', { mantenimientos: ms, admin: true }); const t = pintarOltc(l, '2026-12-28', { mantenimientos: ms });
    assert.equal((a.match(/data-registrar=/g) || []).length, 5); assert.ok(a.includes('data-anular-abrir')); assert.ok(!/data-registrar|data-anular/.test(t));
    assert.ok(t.includes('01/01/2026')); assert.ok(!/<img|undefined|NaN/.test(a + formularioHtml(l, '2026-12-28')));
  });
});

describe('Mantenimiento OLTC · lecturas del contador', () => {
  const eq = (i) => { const r = libro().registros[i]; return { serie: r.serie, matricula: r.matricula, subestacion: r.subestacion }; };
  const lec = (i, fecha, operaciones, extra = {}) => ({ id: `l${fecha}`, equipo: eq(i), fecha, operaciones, contadorNuevo: false, ...extra });
  test('se pegan a su equipo, lo anulado no cuenta y lo que no tiene equipo se avisa', () => {
    const l = aplicarMantenimientos(libro(), [], [lec(0, '2026-01-01', 1000), lec(0, '2026-05-01', 2000), lec(0, '2026-06-01', 9, { anulado: {} }), { ...lec(0, '2026-01-01', 5), equipo: { serie: 'NO EXISTE', matricula: 'X', subestacion: 'Y' } }]);
    assert.equal(l.registros[0].operaciones, 2000); assert.equal(l.registros[0].lecturas.length, 2); assert.equal(estadoDe(l.registros[0], '2026-12-28'), 'al-dia');
    assert.match(avisosOltc(l).join('\n'), /1 lectura del contador no tiene su equipo/); assert.equal(libro().registros[0].operaciones, null);
  });
  test('la lectura exige equipo, fecha y número entero, y no puede ir hacia atrás salvo contador nuevo', () => {
    const r = libro().registros[1]; const ya = [lec(1, '2026-03-01', 5000), lec(1, '2026-09-01', 8000)];
    const p = (x, e = r) => prepararLectura({ fecha: '2026-06-01', operaciones: '6.500', contadorNuevo: false, ...x }, e, '2026-12-28', ya);
    assert.equal(p({}).datos.operaciones, 6500); assert.equal(p({ operaciones: '6500' }).datos.operaciones, 6500); assert.deepEqual(Object.keys(p({}).datos), ['version', 'equipo', 'fecha', 'operaciones', 'contadorNuevo']);
    for (const malo of ['', 'abc', '6.5', '-3', '65,00', '1e3']) assert.match(p({ operaciones: malo }).error, /número de operaciones/, malo);
    assert.match(p({ operaciones: '9999999' }).error, /no puede pasar/); assert.match(p({}, null).error, /equipo/); assert.match(p({ fecha: '' }).error, /fecha/); assert.match(p({ fecha: '2026-12-29' }).error, /posterior/);
    assert.match(p({ fecha: '2026-03-01' }).error, /ya tiene/); assert.match(p({ operaciones: '4000' }).error, /01\/03\/2026 .* 5.000/); assert.match(p({ operaciones: '8001' }).error, /01\/09\/2026/);
    assert.equal(p({ operaciones: '10', contadorNuevo: true }).datos.contadorNuevo, true);
  });
  test('pantalla: dice lo que falta y solo el admin anota o anula', () => {
    const ls = [lec(0, '2026-01-01', 1000)]; const l = aplicarMantenimientos(libro(), [], ls);
    const a = pintarOltc(l, '2026-12-28', { lecturas: ls, admin: true }); const t = pintarOltc(l, '2026-12-28', { lecturas: ls });
    assert.ok(t.includes('1.000 de 300.000')); assert.ok(t.includes('Falta la lectura')); assert.ok(t.includes('Venció en 1997'));
    assert.equal((a.match(/data-lectura=/g) || []).length, 5); assert.ok(a.includes('data-de="lectura"')); assert.ok(!/data-lectura|data-anular/.test(t));
    assert.ok(!/undefined|NaN|null/.test(a + formularioLecturaHtml(l, '2026-12-28')));
  });
});
