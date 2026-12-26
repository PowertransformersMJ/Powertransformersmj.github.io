// Cargabilidad SCADA — SUMA DE CIRCUITOS DESDE UN MES (`suma[nivel].desde`, decisión del Ingeniero 2026-12-26), con datos
// SINTÉTICOS de «EstDemo1» armados por el camino REAL del importador (L-118): marzo con la medida propia, abril con la suma.
// Lo que se exige: antes del `desde` todo es IDÉNTICO a no tener suma; desde ese mes, idéntico a la suma de siempre; el
// periodo une los dos tramos; y sin `desde` la fila es la MISMA.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { especSuma, objetivoConSumas, derivadosDelMes, componerResumen, erroresSuma, textoSuma } from '../assets/js/domain/scada_carga_suma.js';
import { desdeSuma, filaSumaDelMes, mesesConSuma, textoDesdeSuma } from '../assets/js/domain/scada_carga_suma_desde.js';
import { crearAcumulador, acumularArchivo, armarMeses, procesarPuntoMes, docSerie } from '../assets/js/domain/scada_carga_importacion.js';
import { fusionarHomologacion, leerFilasHomologacion } from '../assets/js/domain/scada_carga_homologacion.js';
import { claveId } from '../assets/js/domain/scada_carga_csv.js';
import { filasLista } from '../assets/js/domain/scada_carga_vista.js';
import { filasPeriodo } from '../assets/js/domain/scada_carga_periodo.js';
import { serieMensualEquipo } from '../assets/js/domain/scada_carga_mensual.js';

const C1 = 'EDM301'; const C2 = 'EDM302';   // circuitos de la barra de 13,8 kV de EstDemo1
const MV = 'Mv' + 'Moment';
const pad = (x) => String(x).padStart(2, '0');
const cab = (d, m, a) => ',' + Array.from({ length: 24 }, (_, h) => d + '/' + pad(m) + '/' + String(a).slice(2) + ' ' + h + ':00').join(',');
const filaCsv = (elem, tok, vals) => '/' + 'EstDemo1'.padEnd(8) + '/' + '13.8kV'.padEnd(8) + '/' + elem.padEnd(8) + '/' + tok.padEnd(8) + '/' + MV + ',' + vals.join(',');
const txt = (x) => (x == null ? 'null' : (typeof x === 'string' ? x : x.toFixed(3)));
const RAIZ3 = Math.sqrt(3);
const ventanas = { acepta: { dia: 10 }, rechaza: { dia: 12 }, sinRef: { dia: 14 } };   // 8 h «congeladas» de C1 (horas 2–9)
const enVentana = (d, h) => Object.entries(ventanas).find(([, v]) => v.dia === d && h >= 2 && h <= 9)?.[0] || null;

/**
 * Valores de una hora (día d, hora h del rótulo) de los tres puntos. C1 «congela» sus tres corrientes en las ventanas;
 * C2 se abre (corrientes en cero) el día 16 a las 5; los dos se abren a las 6 (con tensión) y a las 7 (sin tensión);
 * C1 trae su corriente R vacía el día 18 a las 3. El transformador ve la suma real (fase S al doble).
 */
function hora(d, h, { quitar = [] } = {}) {
  const idx = (d - 1) * 24 + h;
  const v = enVentana(d, h);
  const a = (k) => (v ? 30 + k : 30 + 8 * Math.sin(idx / 7) + 0.37 * (idx % 5) + k * Math.cos(idx / 3));
  const b = (k) => 20 + 6 * Math.cos(idx / 5) + 0.29 * (idx % 3) + k * Math.sin(idx / 4);
  const A = { R: a(0), S: a(0.6), T: a(-0.5) }; const B = { R: b(0), S: b(0.4), T: b(-0.3) };
  const abierto2 = d === 16 && h === 5; const abiertos = d === 16 && (h === 6 || h === 7); const sinU = d === 16 && h === 7;
  if (abierto2 || abiertos) { B.R = 0; B.S = 0; B.T = 0; }
  if (abiertos) { A.R = 0; A.S = 0; A.T = 0; }
  const U = 13.6 + 0.05 * Math.sin(idx / 11);
  const fac = v === 'rechaza' ? 1.3 : 1;
  const tr = { R: fac * (A.R + B.R), S: 2 * (A.S + B.S), T: fac * (A.T + B.T) };
  const Sreal = RAIZ3 * U * ((A.R + B.R + A.S + B.S + A.T + B.T) / 3) / 1000;
  const out = {
    swTrafo1: { 'I R': v === 'sinRef' ? null : tr.R, 'I S': tr.S, 'I T': v === 'sinRef' ? null : tr.T, 'U RS': sinU ? null : U, P: -0.9 * Sreal, Q: 0.436 * Sreal },
    [C1]: { 'I R': d === 18 && h === 3 ? null : A.R, 'I S': A.S, 'I T': A.T, P: 0.9 * RAIZ3 * U * A.R / 1000 + 0.0001 * (idx % 7), Q: 0.4 * RAIZ3 * U * A.R / 1000 + 0.0001 * (idx % 5) },
    [C2]: { 'I R': B.R, 'I S': B.S, 'I T': B.T, P: 0.9 * RAIZ3 * U * B.R / 1000 + 0.0001 * (idx % 3), Q: 0.4 * RAIZ3 * U * B.R / 1000 + 0.0001 * (idx % 7) }
  };
  for (const q of quitar) delete out[q];
  return out;
}

/** Los archivos de un mes (un CSV por día, con los puntos de `hora`), como los arrastra el Ingeniero. */
function archivosMes(mes, { quitar = [] } = {}) {
  const [an, m] = mes.split('-').map(Number);
  const dias = new Date(Date.UTC(an, m, 0)).getUTCDate();
  const out = [];
  for (let d = 1; d <= dias; d++) {
    const porHora = Array.from({ length: 24 }, (_, h) => hora(d, h, { quitar }));
    const lineas = [cab(d, m, an)];
    for (const elem of Object.keys(porHora[0])) for (const tok of Object.keys(porHora[0][elem])) lineas.push(filaCsv(elem, tok, porHora.map((x) => txt(x[elem][tok]))));
    // Un circuito de OTRA estación con el mismo nombre no entra (el objetivo es por estación).
    lineas.push('/' + 'EstDemo2'.padEnd(8) + '/' + '13.8kV'.padEnd(8) + '/' + C1.padEnd(8) + '/' + 'I R'.padEnd(8) + '/' + MV + ',' + Array(24).fill('5').join(','));
    out.push({ nombre: 'x_average-' + an + pad(m) + pad(d) + '.csv', ruta: 'Mes/' + pad(d), texto: lineas.join('\n') });
  }
  return out;
}

/** Un mes por el camino REAL del importador; devuelve lo que el worker tiene al final del bucle del mes. */
function cargarMes(mes, filas, { guardados = null, quitar = [], modo = 'completar' } = {}) {
  const acc = crearAcumulador();
  const obj = objetivoConSumas(filas);
  for (const a of archivosMes(mes, { quitar })) acumularArchivo(acc, { nombre: a.nombre, ruta: a.ruta, texto: a.texto, tamano: a.texto.length }, obj);
  const armados = armarMeses(acc, [mes]).get(mes);
  const porCid = {}; const resumen = {}; const docs = {}; const puntos = {};
  for (const [cid, nuevo] of armados) {
    const p = procesarPuntoMes(nuevo, guardados ? guardados[cid] || null : null, modo);
    resumen[cid] = p.resumen; porCid[cid] = { niveles: p.niveles };
    const meta = acc.puntos.get(cid);
    docs[cid] = docSerie(cid, mes, meta, p.niveles);
    puntos[cid] = { clave: meta.clave, est: meta.est, elem: meta.elem, niveles: meta.niveles, meses: [mes] };
  }
  return { acc, porCid, resumen, docs, puntos };
}
const aoa = [['SUBESTACION', 'MATRICULA', 'swTrafo'], ['DEMO UNO', 'T1-X/X-DM1', '/EstDemo1/swTrafo1']];
const base = fusionarHomologacion(leerFilasHomologacion(aoa).filas, null).filas;
const FID = Object.keys(base)[0];
const CID = claveId('EstDemo1', 'swTrafo1');
const CC1 = claveId('EstDemo1', C1); const CC2 = claveId('EstDemo1', C2);
const decision = (extra = {}) => ({ tipo: 'usar', clave: '/EstDemo1/swTrafo1', mapa: { N13_8: 'S' }, niveles_vistos: ['N13_8'], nota: 'suma de prueba EstDemo1',
  clave_excel_vista: '/EstDemo1/swTrafo1', avisos_vistos: [], ...extra });
const conSuma = (de = [C1, C2], mas = {}) => ({ [FID]: { ...base[FID], decision: decision({ suma: { N13_8: { de, fases: ['IR', 'IS', 'IT'], barra_propia: true, ...mas } } }) } });
const FILAS = conSuma();
const SIN_SUMA = { [FID]: { ...base[FID], decision: decision() } };
const tx = { id: 'tx1', identificacion: { matricula: 'T1-X/X-DM1' }, ubicacion: { subestacion_nombre: 'DEMO UNO', zona: 'ORIENTE' }, placa: { potencia_kva: 12500 },
  electrico: { tension_primaria_kv: 34.5, tension_secundaria_kv: 13.8, corriente_nominal_primaria_a: 120, corriente_nominal_secundaria_a: 300 } };
const MAR = cargarMes('2026-03', FILAS);
const DER_MAR = derivadosDelMes({ mes: '2026-03', porCid: MAR.porCid, filas: FILAS });
const resumenMes = (mes, carga, der) => ({ mes, claves: { ...carga.resumen, ...der } });
const catalogoDe = (...cargas) => {
  const puntos = {};
  for (const c of cargas) for (const [cid, p] of Object.entries(c.puntos)) puntos[cid] = { ...p, meses: [...new Set([...((puntos[cid] && puntos[cid].meses) || []), ...p.meses])].sort() };
  const meses = {}; for (const c of cargas) for (const p of Object.values(c.puntos)) for (const m of p.meses) meses[m] = { completo: true };
  return { meses, puntos };
};

const ABR = cargarMes('2026-04', FILAS);
const D = '2026-04';
const DESDE = conSuma([C1, C2], { desde: D });
const der = (mes, carga, filas) => derivadosDelMes({ mes, porCid: carga.porCid, filas });
const cat = catalogoDe(MAR, ABR);
const resDe = (filas) => ({ '2026-03': resumenMes('2026-03', MAR, der('2026-03', MAR, filas)), '2026-04': resumenMes('2026-04', ABR, der('2026-04', ABR, filas)) });
const lista = (filas, mes, res = resDe(filas)) => filasLista({ parque: [tx], homologacion: { filas }, catalogo: cat, resumenMes: res[mes] })[0];
const periodo = (filas, meses, res = resDe(filas)) => filasPeriodo({ parque: [tx], homologacion: { filas }, catalogo: cat, meses, resumenes: res,
  filasPorMes: Object.fromEntries(meses.map((m) => [m, [lista(filas, m, res)]])) })[0];

describe('la fila del mes', () => {
  test('sin `desde`, sin suma o sin mes: la MISMA fila; con él, sin la suma solo antes; no muta', () => {
    assert.equal(filaSumaDelMes(FILAS[FID], '2026-01'), FILAS[FID]);
    assert.equal(filaSumaDelMes(SIN_SUMA[FID], '2026-01'), SIN_SUMA[FID]);
    assert.equal(filaSumaDelMes(DESDE[FID], null), DESDE[FID]);
    assert.equal(filaSumaDelMes(DESDE[FID], D), DESDE[FID]);
    assert.equal(filaSumaDelMes(null, D), null);
    const copia = structuredClone(DESDE[FID]);
    assert.equal(especSuma(filaSumaDelMes(DESDE[FID], '2026-03')), null);
    assert.deepEqual(DESDE[FID], copia);
    assert.deepEqual(filaSumaDelMes(DESDE[FID], '2026-03').decision, SIN_SUMA[FID].decision);
  });
  test('dos niveles: cada uno con su mes', () => {
    const f = { decision: { tipo: 'usar', suma: { N13_8: { de: ['a'], desde: '2026-04' }, N34_5: { de: ['b'] } } } };
    assert.deepEqual(Object.keys(filaSumaDelMes(f, '2026-03').decision.suma), ['N34_5']);
  });
  test('rótulos, meses y firma: la firma NO cambia; un `desde` mal escrito no se guarda', () => {
    const sp = especSuma(DESDE[FID]).porNivel.N13_8;
    assert.equal(sp.desde, D);
    assert.equal(sp.firma, especSuma(FILAS[FID]).porNivel.N13_8.firma);
    assert.equal('desde' in especSuma(FILAS[FID]).porNivel.N13_8, false);
    assert.equal(textoDesdeSuma(sp), ' desde abr-2026'); assert.equal(textoDesdeSuma({}), '');
    assert.match(textoSuma(especSuma(DESDE[FID])), /desde abr-2026/);
    assert.deepEqual(mesesConSuma(sp, ['2026-03', '2026-04', '2026-05']), ['2026-04', '2026-05']);
    assert.equal(desdeSuma({ desde: '2026-13' }), null);
    const err = (x) => erroresSuma(DESDE[FID], conSuma([C1, C2], x)[FID].decision, { filas: DESDE, puntos: cat.puntos, filaId: FID });
    assert.deepEqual(err({ desde: D }), []);
    for (const m of ['2026-13', 'abril', null, 202604]) assert.match(err({ desde: m }).join(' '), /va como AAAA-MM/);
  });
});

describe('importación, lista, periodo y mes a mes', () => {
  test('el derivado se calcula solo desde ese mes, igual al de siempre', () => {
    assert.deepEqual(der('2026-03', MAR, DESDE), {});
    assert.deepEqual(der('2026-04', ABR, DESDE), der('2026-04', ABR, FILAS));
  });
  test('antes: la lista es idéntica a no tener suma; desde: la cifra de la suma', () => {
    assert.deepEqual(lista(DESDE, '2026-03'), lista(SIN_SUMA, '2026-03'));
    const a = lista(DESDE, '2026-04'); const b = lista(FILAS, '2026-04');
    assert.equal(a.pct, b.pct); assert.equal(a.clase, b.clase); assert.deepEqual(a.motivos, b.motivos);
    assert.notEqual(a.pct, lista(SIN_SUMA, '2026-04').pct, 'la prueba distingue las dos medidas (fase S al doble)');
  });
  test('un derivado que falte en un mes de la suma deja sin cifra ESE mes (nunca la medida propia)', () => {
    const res = resDe(SIN_SUMA);
    assert.equal(lista(DESDE, '2026-04', res).pct, null);
    assert.equal(lista(DESDE, '2026-03', res).pct, lista(SIN_SUMA, '2026-03').pct);
    assert.match(periodo(DESDE, ['2026-03', '2026-04'], res).motivoNulo, /falta calcular la suma de circuitos/);
  });
  test('periodo: une los dos tramos sin pedir la suma de los meses anteriores; si termina antes, como sin suma', () => {
    const p = periodo(DESDE, ['2026-03', '2026-04']);
    const s = p.niveles.find((n) => n.nivel === 'N13_8');
    assert.ok(p.pct != null, p.motivoNulo);
    assert.deepEqual(p.periodo.meses, ['2026-03', '2026-04']);
    assert.equal(s.n, lista(DESDE, '2026-03').niveles.find((n) => n.nivel === 'N13_8').n + lista(DESDE, '2026-04').niveles.find((n) => n.nivel === 'N13_8').n);
    // Referencia independiente: p99 de las horas propias de marzo junto a las sumadas de abril (con las más altas guardadas).
    const lo = Math.min(lista(DESDE, '2026-03').pct, lista(DESDE, '2026-04').pct); const hi = Math.max(lista(DESDE, '2026-03').pct, lista(DESDE, '2026-04').pct);
    assert.ok(p.pct >= lo && p.pct <= hi);
    assert.match(s.etiqueta, /suma de circuitos desde abr-2026/);
    assert.deepEqual(periodo(DESDE, ['2026-03']), periodo(SIN_SUMA, ['2026-03']));
  });
  test('mes a mes: las mismas cifras de la lista y el acumulado del periodo', () => {
    const s = serieMensualEquipo({ tx, homologacion: { filas: DESDE }, catalogo: cat, punto: cat.puntos[CID], resumenes: resDe(DESDE) });
    assert.deepEqual(s.map((x) => x.mensual.pct), ['2026-03', '2026-04'].map((m) => lista(DESDE, m).pct));
    assert.equal(s[1].acumulado.pct, periodo(DESDE, ['2026-03', '2026-04']).pct);
  });
});

describe('pantallas (por fuente)', () => {
  const src = (f) => readFileSync(new URL('../assets/js/' + f, import.meta.url), 'utf8');
  test('detalle, historia, lector, importador y diálogo usan la fila del mes', () => {
    const det = src('ui/cargabilidad-scada/detalle.js');
    assert.equal([...det.matchAll(/calcularEquipo\(\{ tx: a\.tx, fila: filaDelRango\(a\)/g)].length, 3);
    assert.match(det, /mesesConSuma\(sp, existentes\)/);
    assert.match(src('data/scada_carga_suma.js'), /const suya = especSuma\(filaSumaDelMes\(fila, mes\)\);/);
    assert.match(src('ui/scada-datos/importar-mes.js'), /const f = filaSumaDelMes\(fBase, mes\)/);
    assert.match(src('ui/scada-datos/homologacion.js'), /suma\[nv\]\.desde = sumaGuardada\[nv\]\.desde/, '«Guardar» no extiende la suma a todo el año');
  });
});
