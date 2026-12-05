// Facturación · Actas por mes de los aliados (99 §245): el modelo (domain/facturacion_actas_aliados.js) — la clave y el
// id del acta, el documento de 20 campos amarrado con firestore.rules, el total con la regla de cada aliado, qué hacer al
// capturar (decidirCaptura, casos A–E con las respuestas 11.2 y 11.3 del Ingeniero: NADA se anula solo) y la lista por
// mes. Datos INVENTADOS: ninguna matrícula, OT, valor, lugar ni persona real.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
import * as A from '../assets/js/domain/facturacion_actas_aliados.js';
import { GENERADORES, NUMEROS_TECNICOS } from '../assets/js/domain/facturacion_generadores.js';
import { ESTADOS_ACTA, ETIQUETA_ESTADO } from '../assets/js/domain/facturacion_actas.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');

/** Unos datos de acta inventados (CDM G1 por defecto). */
const datos = (extra = {}) => ({
  generador: 'cdm-g1', tipo: 'ACTA', detalle: 'DETALLE FICTICIO', periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15',
  fechaActa: '2031-04-20', nombre: 'Acta_FICTICIA_2031-04', totalCentavos: 35100,
  equipos: [
    { matricula: 'MAT-UNO', ot: '1001', items: [{ id: 1, cantidad: 1, precio: 100 }, { id: 2, cantidad: 1, precio: 50.5 }] },
    { matricula: 'MAT-DOS', ot: '1002', items: [{ id: 1, cantidad: 2, precio: 100 }] }
  ],
  ...extra
});
const ARCH = { docx: { huella: 'a'.repeat(64), bytes: 1000, partes: 1 }, xlsx: { huella: 'b'.repeat(64), bytes: 500, partes: 1 } };
const QUIEN = { uid: 'u1', nombre: 'Persona Ficticia' };

describe('la clave del acta y su id (la huella de los DATOS, no la del Word)', () => {
  test('es estable aunque cambie el orden de los equipos o de los ítems, y la matrícula se compara sin espacios ni signos', async () => {
    const d = datos();
    const otra = datos({ equipos: [{ ...d.equipos[1] }, { ...d.equipos[0], matricula: 'mat uno', items: [...d.equipos[0].items].reverse() }] });
    assert.equal(A.claveCanonica(d), A.claveCanonica(otra));
    const id = await A.idActaAliado(d);
    assert.match(id, /^[0-9a-f]{64}$/);
    assert.equal(await A.idActaAliado(otra), id);
    assert.ok(A.esIdAliado(id));
    // No entran el nombre, la fecha del acta ni el detalle: volver a Generar otro día, sin cambios, es la MISMA acta.
    assert.equal(await A.idActaAliado(datos({ nombre: 'otro', fechaActa: '2031-04-30', detalle: 'otro' })), id);
  });
  test('cambia si cambia una cantidad, un precio, una fecha del servicio, el total, la OT o el tipo; el sufijo de la subida da otro id', async () => {
    const id = await A.idActaAliado(datos());
    const cambios = [
      datos({ equipos: [{ ...datos().equipos[0], items: [{ id: 1, cantidad: 1.46, precio: 100 }, { id: 2, cantidad: 1, precio: 50.5 }] }, datos().equipos[1]] }),
      datos({ equipos: [{ ...datos().equipos[0], items: [{ id: 1, cantidad: 1, precio: 101 }, { id: 2, cantidad: 1, precio: 50.5 }] }, datos().equipos[1]] }),
      datos({ servicioDesde: '2031-04-02' }), datos({ servicioHasta: '2031-04-16' }), datos({ totalCentavos: 35101 }),
      datos({ equipos: [{ ...datos().equipos[0], ot: '1009' }, datos().equipos[1]] }), datos({ periodo: '2031-05', servicioHasta: '2031-05-02' })
    ];
    const ids = await Promise.all(cambios.map((c) => A.idActaAliado(c)));
    for (const x of ids) assert.notEqual(x, id);
    assert.equal(new Set(ids).size, ids.length);
    assert.notEqual(await A.idActaAliado(datos(), 'c'.repeat(64)), id);
    assert.equal(await A.idActaAliado(datos(), 'c'.repeat(64)), await A.idActaAliado(datos(), 'c'.repeat(64)));
  });
});

describe('el total con la regla de CADA aliado (lo que imprime su Word)', () => {
  const eqs = [{ matricula: 'M1', ot: '', items: [{ id: 1, cantidad: 1.46, precio: 1000.6 }, { id: 2, cantidad: 3, precio: 10.4 }] }, { matricula: 'M2', ot: '', items: [{ id: 3, cantidad: 1, precio: 0.5 }] }];
  test('APPLUS, TYS y Moto: Σ Math.round(precio) × cantidad (con la cantidad 1,46) y Math.round de la suma × 100', () => {
    const suma = Math.round(1000.6) * 1.46 + Math.round(10.4) * 3 + Math.round(0.5) * 1;
    for (const g of ['applus', 'tys-g2', 'tys-g3', 'moto']) {
      assert.equal(A.sumaDelGenerador(g, eqs), suma, g);
      assert.equal(A.totalCentavosDe(g, eqs), Math.round(suma) * 100, g);
    }
    assert.equal(A.totalCentavosDe('applus', eqs) % 100, 0);
  });
  test('CDM G1 (y la UT): Σ Math.round(precio × cantidad); PLS-RCO conserva los centavos; COMULSA no tiene regla', () => {
    const cdm = Math.round(1000.6 * 1.46) + Math.round(10.4 * 3) + Math.round(0.5);
    assert.equal(A.totalCentavosDe('cdm-g1', eqs), cdm * 100);
    assert.equal(A.totalCentavosDe('aceite-cidet-cdm', eqs), cdm * 100);
    const pls = Math.round(100060 * 1.46) + Math.round(1040 * 3) + Math.round(50 * 1);
    assert.equal(A.totalCentavosDe('pls-rco', eqs), pls);
    assert.notEqual(pls % 100, 0, 'el ejemplo tiene centavos');
    assert.equal(A.totalCentavosDe('comulsa', eqs), null);
    assert.equal(A.sumaDelGenerador('comulsa', eqs), null);
  });
  test('el subtotal de un equipo («Ver equipos») usa la misma regla; sin ítems, null', () => {
    assert.equal(A.subtotalCentavosEquipo('cdm-g1', eqs[0]), (Math.round(1000.6 * 1.46) + Math.round(31.2)) * 100);
    // En pesos ENTEROS, como su Word (1.ª revisión de 99 §245); PLS-RCO conserva los centavos.
    assert.equal(A.subtotalCentavosEquipo('applus', eqs[0]), Math.round(1001 * 1.46 + 10 * 3) * 100);
    assert.equal(A.subtotalCentavosEquipo('pls-rco', eqs[1]), 50);
    assert.equal(A.subtotalCentavosEquipo('applus', { matricula: 'M', items: [] }), null);
    assert.equal(A.subtotalCentavosEquipo('comulsa', eqs[0]), null);
  });
  test('los pesos en formato colombiano, con centavos solo si los hay', () => {
    assert.equal(A.formatoPesos(123456700), '$ 1.234.567');
    assert.equal(A.formatoPesos(123456789), '$ 1.234.567,89');
    assert.equal(A.formatoPesos(5), '$ 0,05');
    assert.equal(A.formatoPesos(0), '$ 0');
    assert.equal(A.formatoPesos(-150), '−$ 1,50');
    assert.equal(A.formatoPesos(NaN), '—');
  });
});

describe('el documento que se guarda (forma exacta de la regla: 20 campos)', () => {
  test('una generada: Word y Excel, Preparada, contrato fijo del aliado, reemplazaA vacío si él no eligió anular nada', () => {
    const d = A.documentoAliado(datos(), { archivos: ARCH, estado: 'preparada', origen: 'generar', quien: QUIEN, ts: 1 });
    assert.equal(Object.keys(d).length, 20);
    assert.equal(d.v, 2);
    assert.equal(d.contrato, '4124000154');
    assert.equal(d.reemplazaA, '');
    assert.deepEqual(d.archivos, ARCH);
    assert.deepEqual(d.estadoPor, QUIEN);
    assert.equal(d.cargadoEn, 1);
  });
  test('una subida: Excel opcional, sin equipos o con equipos sin ítems, Enviada o Aprobada; COMULSA con su contrato', () => {
    const d = A.documentoAliado(datos({ generador: 'comulsa', equipos: [] }), { archivos: { docx: ARCH.docx }, estado: 'aprobada', origen: 'subida', quien: QUIEN, ts: 1 });
    assert.deepEqual(Object.keys(d.archivos), ['docx']);
    assert.equal(d.contrato, A.CONTRATO_COMULSA);
    assert.equal(d.contrato, '4126000107');
    const e = A.documentoAliado(datos({ equipos: [{ matricula: 'MAT-UNO', ot: '', items: [] }] }), { archivos: ARCH, estado: 'enviada', origen: 'subida', quien: QUIEN, ts: 1, reemplazaA: 'd'.repeat(64) });
    assert.equal(e.reemplazaA, 'd'.repeat(64));
  });
  test('NO arma un documento que la regla negaría (y lo dice en palabras)', () => {
    const malos = [
      [datos({ generador: 'comulsa' }), { origen: 'generar' }],
      [datos(), { origen: 'generar', archivos: { docx: ARCH.docx } }],
      [datos(), { origen: 'generar', estado: 'enviada' }],
      [datos({ equipos: [] }), { origen: 'generar' }],
      [datos({ equipos: [{ matricula: 'M', ot: '', items: [] }] }), { origen: 'generar' }],
      [datos({ generador: 'aceite-cidet-cdm' }), {}],
      [datos({ tipo: 'PRUEBAS' }), {}],
      [datos({ periodo: '2031-06' }), {}],
      [datos({ servicioDesde: '2031-04-16' }), {}],
      [datos({ totalCentavos: 1.5 }), {}],
      [datos({ nombre: 'dos\nlíneas' }), {}],
      [datos({ detalle: 'x'.repeat(121) }), {}],
      [datos(), { reemplazaA: 'no' }],
      [datos(), { origen: 'otro' }],
      [datos(), { archivos: { docx: { ...ARCH.docx, partes: 5 }, xlsx: ARCH.xlsx } }],
      [datos({ equipos: Array.from({ length: 151 }, (_, i) => ({ matricula: 'M' + i, ot: '', items: [{ id: 1, cantidad: 1, precio: 1 }] })) }), {}],
      [datos({ equipos: [{ matricula: 'M', ot: '', items: Array.from({ length: 41 }, () => ({ id: 1, cantidad: 1, precio: 1 })) }] }), {}]
    ];
    for (const [d, op] of malos) {
      assert.throws(() => A.documentoAliado(d, { archivos: ARCH, estado: 'preparada', origen: 'generar', quien: QUIEN, ts: 1, ...op }), /no se puede guardar/, JSON.stringify(op) + ' ' + JSON.stringify(d).slice(0, 80));
    }
  });
});

describe('amarre con firestore.rules (bloque «Actas por mes de los aliados»)', () => {
  const R = leer('firestore.rules');
  const ini = R.indexOf('// Facturación · Actas por mes de los aliados');
  const fin = R.indexOf('// Facturación · Actas registradas de la UT CIDET-CDM', ini);
  const B = ini > 0 && fin > ini ? R.slice(ini, fin) : '';
  const sc = B.replace(/\/\/.*$/gm, '');
  test('existe, va ANTES del bloque §244, cita 99 §245', () => {
    assert.ok(B.length > 2000, 'no encontré el bloque');
    assert.match(B, /99 §245/);
  });
  test('las claves de la meta en la regla son EXACTAMENTE las 20 del documento que arma la página', () => {
    const m = /d\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/.exec(sc);
    assert.ok(m);
    const claves = [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]).sort();
    assert.equal(claves.length, 20);
    assert.deepEqual(claves, Object.keys(A.documentoAliado(datos(), { archivos: ARCH, estado: 'preparada', origen: 'generar', quien: QUIEN, ts: 1 })).sort());
    assert.match(sc, /d\.size\(\) == 20/);
    assert.match(sc, new RegExp(`d\\.v == ${A.VERSION_ACTA_ALIADO}\\b`));
  });
  test('la lista de combinaciones de la regla es COMBINACIONES_ACTA; los contratos son los de GENERADORES y el de COMULSA', () => {
    const m = /d\.generador \+ '\|' \+ d\.contrato \+ '\|' \+ d\.tipo in \[([^\]]*)\]/.exec(sc);
    assert.ok(m, 'no encontré la lista de combinaciones');
    assert.deepEqual([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]), [...A.COMBINACIONES_ACTA]);
    for (const c of A.COMBINACIONES_ACTA) assert.equal(c.split('|').length, 3, 'cada combinación tiene exactamente dos «|»');
    for (const a of A.ALIADOS_ACTAS) {
      const g = GENERADORES.find((x) => x.id === a.id);
      if (a.conGenerador) assert.equal(a.contrato, g.contrato, a.id);
      else assert.equal(g, undefined, a.id + ' no tiene generador');
      assert.ok(NUMEROS_TECNICOS.includes(a.contrato), a.contrato + ' en NUMEROS_TECNICOS');
    }
    assert.equal(A.ALIADOS_ACTAS.length, 8);
    assert.deepEqual(A.ALIADOS_ACTAS.filter((a) => a.coleccion === 'aliados').map((a) => a.id), ['applus', 'cdm-g1', 'tys-g2', 'tys-g3', 'moto', 'pls-rco', 'comulsa']);
  });
  test('los estados, orígenes y topes de la regla son los del dominio', () => {
    assert.match(sc, new RegExp("d\\.estado in \\[" + ESTADOS_ACTA.map((e) => `'${e}'`).join(', ') + '\\]'), 'facAliEstado: los 4 estados');
    assert.match(sc, new RegExp("d\\.estado in \\(sub \\? \\[" + A.ESTADOS_AL_SUBIR.map((e) => `'${e}'`).join(', ') + "\\] : \\[" + A.ESTADOS_AL_GENERAR.map((e) => `'${e}'`).join(', ') + '\\]\\)'));
    assert.match(sc, new RegExp("d\\.origen in \\[" + A.ORIGENES.map((e) => `'${e}'`).join(', ') + '\\]'));
    assert.match(sc, new RegExp(`d\\.equipos is list && d\\.equipos\\.size\\(\\) <= ${A.TOPES_ALIADO.equipos}`), 'equipos: una LISTA (1.ª revisión)');
    assert.match(sc, new RegExp(`e\\.items is list && e\\.items\\.size\\(\\) <= ${A.TOPES_ALIADO.items}`), 'items: una LISTA (1.ª revisión)');
    assert.match(sc, new RegExp(`d\\.detalle\\.matches\\('\\^\\.\\{0,${A.TOPES_ALIADO.detalle}\\}\\$'\\)`));
    assert.match(sc, new RegExp(`d\\.nombre\\.matches\\('\\^\\.\\{1,${A.TOPES_ALIADO.texto}\\}\\$'\\)`));
    assert.match(sc, new RegExp(`e\\.ot\\.matches\\('\\^\\.\\{0,${A.TOPES_ALIADO.ot}\\}\\$'\\)`));
    assert.match(sc, new RegExp(`request\\.query\\.limit <= ${A.TOPES_ALIADO.listado}`));
    assert.match(sc, /id\.matches\('\^\[0-9a-f\]\{64\}\$'\)/, 'el id es la huella de 64 hex (esIdAliado)');
    assert.match(sc, /\(sub \|\| d\.generador != 'comulsa'\)/, 'COMULSA solo a mano');
    assert.match(sc, /d\.periodo in \[d\.servicioDesde\[0:7\], d\.servicioHasta\[0:7\]\]/, 'el mes es el del inicio o el del fin del servicio');
    // reemplazaA: la otra, del MISMO aliado, pasa a Anulada en ESTE lote (su estadoEn es la hora del lote; 1.ª revisión).
    assert.match(sc, /x\.estado == 'anulada' && x\.estadoEn == request\.time && x\.generador == gen/);
    assert.match(sc, /facAliAnuladaAqui\(getAfter\(facAliRuta\(d\.reemplazaA\)\)\.data, d\.generador\)/, 'al crear');
    assert.match(sc, /facAliAnuladaAqui\(getAfter\(facAliRuta\(d\.reemplazaA\)\)\.data, resource\.data\.generador\)/, 'el enlace de después (respuesta 11.2)');
    assert.match(sc, /allow update: if facAdmin\(\) && \(facAliEstado\(\) \|\| facAliEnlace\(id\)\);/);
    assert.match(sc, /affectedKeys\(\)\.hasOnly\(\['reemplazaA'\]\)\s*&& resource\.data\.reemplazaA == ''/, 'el enlace: solo reemplazaA, y solo una vez');
    assert.equal(A.COL_ACTAS_ALIADOS, 'facturacion_actas_aliados');
    assert.match(sc, new RegExp(`match /${A.COL_ACTAS_ALIADOS}/\\{id\\}`));
  });
});

describe('decidirCaptura: qué hacer al capturar (A → C → B → D → E; respuestas 11.2 y 11.3: NADA se anula solo)', () => {
  const reg = (id, extra = {}) => ({ id, ...datos(), nombre: 'Acta ' + id, estado: 'preparada', ...extra });
  const nueva = datos({ totalCentavos: 36000 });
  test('A: el id ya existe → no se guarda; si está Anulada, explica cómo volver a contarla', () => {
    const r = A.decidirCaptura({ id: 'x', datos: nueva, existente: reg('x', { estado: 'enviada' }) });
    assert.equal(r.caso, 'A'); assert.equal(r.guardar, false);
    assert.match(r.mensaje, /Ya estaba guardada en SGM \(Enviada\)/);
    const z = A.decidirCaptura({ id: 'x', datos: nueva, existente: reg('x', { estado: 'anulada' }) });
    assert.match(z.mensaje, /Anulada.*vuelva a contar/);
  });
  test('C: una vigente Enviada o Aprobada que se cruza → NO se guarda sola: espera su clic (aunque también haya una Preparada igual)', () => {
    for (const estado of ['enviada', 'aprobada']) {
      const r = A.decidirCaptura({ id: 'n', datos: nueva, registradas: [reg('p'), reg('e', { estado })] });
      assert.equal(r.caso, 'C', estado);
      assert.equal(r.guardar, false); assert.equal(r.esperaClic, true);
      assert.deepEqual(r.ofrecerAnular, []);
      assert.match(r.mensaje, new RegExp('Ya hay un acta ' + ETIQUETA_ESTADO[estado] + ' con estos equipos'));
    }
  });
  test('B: UNA sola vigente Preparada con el MISMO conjunto de matrículas → se GUARDA y se OFRECE anular la anterior (no se anula sola)', () => {
    const r = A.decidirCaptura({ id: 'n', datos: nueva, registradas: [reg('p', { equipos: [{ matricula: 'mat dos', ot: '', items: [] }, { matricula: 'MAT-UNO', ot: '', items: [] }] })] });
    assert.equal(r.caso, 'B');
    assert.equal(r.guardar, true); assert.equal(r.esperaClic, false);
    assert.deepEqual(r.ofrecerAnular.map((x) => x.id), ['p']);
    assert.equal(r.reemplazaA, undefined, 'decidirCaptura nunca llena reemplazaA: solo él, con su clic');
    assert.match(r.mensaje, /¿Anula la anterior\?/);
  });
  test('D: un complemento que cubre MENOS equipos no es B; (X,Y) frente a (X,Z) tampoco; varias que se cruzan; una sin lista del mismo mes', () => {
    const complemento = A.decidirCaptura({ id: 'n', datos: datos({ equipos: [datos().equipos[0]] }), registradas: [reg('p')] });
    assert.equal(complemento.caso, 'D');
    assert.equal(complemento.posibleDuplicado, true);
    const xz = A.decidirCaptura({ id: 'n', datos: nueva, registradas: [reg('p', { equipos: [datos().equipos[0], { matricula: 'MAT-TRES', ot: '', items: [] }] })] });
    assert.equal(xz.caso, 'D');
    const varias = A.decidirCaptura({ id: 'n', datos: nueva, registradas: [reg('p'), reg('q')] });
    assert.equal(varias.caso, 'D');
    assert.deepEqual(varias.ofrecerAnular.map((x) => x.id), ['p', 'q']);
    // Una sin lista del mismo mes cuenta SOLO con el mismo total (como la lista: posiblesDuplicadas; 1.ª revisión).
    const sinEquipos = (extra) => reg('s', { equipos: [], servicioDesde: '2031-04-20', servicioHasta: '2031-04-28', totalCentavos: nueva.totalCentavos, ...extra });
    const sinLista = A.decidirCaptura({ id: 'n', datos: nueva, registradas: [sinEquipos()] });
    assert.equal(sinLista.caso, 'D');
    assert.equal(sinLista.guardar, true);
    assert.deepEqual(sinLista.ofrecerAnular.map((x) => x.id), ['s']);
    assert.match(sinLista.mensaje, /Puede ser la misma acta que «Acta s»/);
    assert.equal(A.decidirCaptura({ id: 'n', datos: nueva, registradas: [sinEquipos({ totalCentavos: nueva.totalCentavos + 100 })] }).caso, 'E', 'otro total: no es la misma');
    // Una Enviada o Aprobada sin lista: posible duplicado, pero NUNCA se ofrece anularla (va en `cruzadas`, para la subida).
    for (const estado of ['enviada', 'aprobada']) {
      const f = A.decidirCaptura({ id: 'n', datos: nueva, registradas: [sinEquipos({ estado })] });
      assert.deepEqual([f.caso, f.guardar, f.posibleDuplicado], ['D', true, true], estado);
      assert.deepEqual(f.ofrecerAnular, [], estado + ': no se ofrece anular lo ya facturado');
      assert.deepEqual(f.cruzadas.map((x) => [x.id, x.estado]), [['s', estado]]);
    }
  });
  test('E: Moto con ida y vuelta (la misma matrícula, servicios que no se cruzan); anuladas, otro aliado u otro tipo no cuentan; él mismo (mismo id) no cuenta', () => {
    const ida = datos({ generador: 'moto', servicioDesde: '2031-04-01', servicioHasta: '2031-04-03' });
    const vuelta = datos({ generador: 'moto', servicioDesde: '2031-04-10', servicioHasta: '2031-04-12' });
    assert.equal(A.decidirCaptura({ id: 'n', datos: vuelta, registradas: [reg('i', ida)] }).caso, 'E');
    assert.equal(A.decidirCaptura({ id: 'n', datos: nueva, registradas: [reg('a', { estado: 'anulada' }), reg('o', { generador: 'tys-g2' }), reg('n')] }).caso, 'E');
    assert.equal(A.decidirCaptura({ id: 'n', datos: datos({ generador: 'applus', tipo: 'PRUEBAS' }), registradas: [reg('b', { generador: 'applus', tipo: 'BRIGADA' })] }).caso, 'E');
    const e = A.decidirCaptura({ id: 'n', datos: nueva, registradas: [] });
    assert.deepEqual([e.caso, e.guardar, e.mensaje], ['E', true, '']);
  });
  test('la UT: el reemplazo exige además el mismo departamento (con otro departamento no se ofrece anular)', () => {
    const ut = (extra) => ({ ...datos({ generador: 'aceite-cidet-cdm', tipo: 'CDM' }), departamento: 'DEPTO UNO', ...extra });
    const otraDepto = { id: 'u', ...ut({ departamento: 'DEPTO DOS' }), nombre: 'UT', estado: 'preparada' };
    assert.equal(A.decidirCaptura({ id: 'n', datos: ut(), registradas: [otraDepto], ut: true }).caso, 'E');
    const mismo = { id: 'u', ...ut({ departamento: 'depto  uno' }), nombre: 'UT', estado: 'preparada' };
    assert.equal(A.decidirCaptura({ id: 'n', datos: ut(), registradas: [mismo], ut: true }).caso, 'B');
  });
});

describe('la lista por mes: un solo modelo para la UT (v1) y los aliados (v2)', () => {
  const v1 = { id: 'ut1', v: 1, generador: 'aceite-cidet-cdm', contrato: '4125000086', tipo: 'CIDET', departamento: 'DEPTO UNO', zona: 'Z', periodo: '2031-04', servicioDesde: '2031-04-01', servicioHasta: '2031-04-15', fechaActa: '2031-04-20', nombre: 'UT', total: 351, equipos: datos().equipos, archivos: ARCH, huellaXlsx: ARCH.xlsx.huella, estado: 'enviada', cargadoEn: { toMillis: () => 5 } };
  const v2 = (id, extra = {}) => ({ id, v: 2, contrato: '4124000154', origen: 'generar', reemplazaA: '', archivos: ARCH, ...datos(), estado: 'preparada', ...extra });
  test('vistaActa: la v1 pasa su total a centavos, es «Registrada (UT)» y solo de consulta; la v2 conserva su forma', () => {
    const a = A.vistaActa(v1);
    assert.deepEqual([a.coleccion, a.generador, a.etiqueta, a.totalCentavos, a.origen, a.soloConsulta, a.detalle, a.departamento, a.cargadoEnMs], ['ut', 'aceite-cidet-cdm', 'UT CIDET-CDM', 35100, 'registro', true, 'CIDET · análisis de aceite', 'DEPTO UNO', 5]);
    const b = A.vistaActa(v2('x'));
    assert.deepEqual([b.coleccion, b.etiqueta, b.totalCentavos, b.origen, b.soloConsulta, b.departamento], ['aliados', 'CDM G1', 35100, 'generar', false, '']);
    assert.equal(A.ETIQUETA_ORIGEN[a.origen], 'Registrada (UT)');
    assert.equal(A.vistaActa(null), null);
  });
  test('agruparPorMes: el mes más reciente primero, aliados en su orden, sumas en centavos; las anuladas no suman', () => {
    const vistas = [A.vistaActa(v1),
      A.vistaActa(v2('a', { estado: 'aprobada', totalCentavos: 1050 })), A.vistaActa(v2('b', { totalCentavos: 200, equipos: [{ matricula: 'MAT-OTRA', ot: '', items: [] }] })),
      A.vistaActa(v2('c', { estado: 'anulada', totalCentavos: 99900 })),
      A.vistaActa(v2('d', { generador: 'applus', tipo: 'BRIGADA', periodo: '2031-05', servicioHasta: '2031-05-02', totalCentavos: 777 }))];
    const g = A.agruparPorMes(vistas);
    assert.deepEqual(g.map((m) => [m.periodo, m.mes, m.facturado, m.preparado, m.anuladas]), [['2031-05', 'Mayo 2031', 0, 777, 0], ['2031-04', 'Abril 2031', 35100 + 1050, 200, 1]]);
    assert.deepEqual(g[1].aliados.map((x) => [x.etiqueta, x.facturado, x.preparado, x.anuladas, x.actas.length]), [['UT CIDET-CDM', 35100, 0, 0, 1], ['CDM G1', 1050, 200, 1, 3]]);
  });
  test('posiblesDuplicadas: dos vigentes del mismo aliado y tipo que se cruzan, o del mismo mes y total cuando una no tiene lista', () => {
    const a = A.vistaActa(v2('a')); const b = A.vistaActa(v2('b', { totalCentavos: 1 }));
    assert.deepEqual([...A.posiblesDuplicadas([a, b])].sort(), ['a', 'b']);
    assert.deepEqual([...A.posiblesDuplicadas([a, A.vistaActa(v2('b', { estado: 'anulada' }))])], []);
    assert.deepEqual([...A.posiblesDuplicadas([a, A.vistaActa(v2('b', { generador: 'tys-g2' }))])], []);
    const sin = A.vistaActa(v2('s', { equipos: [], servicioDesde: '2031-04-20', servicioHasta: '2031-04-28' }));
    assert.deepEqual([...A.posiblesDuplicadas([a, sin])].sort(), ['a', 's']);
    assert.deepEqual([...A.posiblesDuplicadas([a, { ...sin, totalCentavos: 5 }])], []);
    const g = A.agruparPorMes([a, b]);
    assert.equal(g[0].aliados[0].posiblesDuplicados, 2);
  });
  test('los meses: texto, suma y ventana P−3…P+3', () => {
    assert.equal(A.textoMes('2031-11'), 'Noviembre 2031');
    assert.equal(A.textoMes('x'), '');
    assert.equal(A.sumarMeses('2031-01', -3), '2030-10');
    assert.equal(A.sumarMeses('2031-11', 3), '2032-02');
    assert.deepEqual(A.ventanaDe('2031-06'), { desde: '2031-03', hasta: '2031-09' });
    assert.equal(A.textoServicio(datos()), '01/04–15/04');
    assert.equal(A.textoOt(Number.NaN), '');
    assert.equal(A.textoOt('NaN'), '');
    assert.equal(A.textoOt(''), '');
    assert.equal(A.textoOt(1001), '1001');
    assert.equal(A.textoOt(' PENDIENTE '), 'PENDIENTE');
  });
});
