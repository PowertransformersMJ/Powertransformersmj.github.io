// Cifra provisional aceptada como firme por el Ingeniero (2027-01-02). Estación inventada (EstDemo).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { estadisticas } from '../assets/js/domain/scada_carga_kpis.js';
import { cifraAceptada, textoAceptada, rotuloProvisional } from '../assets/js/domain/scada_carga_aceptada.js';
import { conteosHomologacion, fusionarHomologacion, leerFilasHomologacion } from '../assets/js/domain/scada_carga_homologacion.js';
import { calcularEquipo, filasLista } from '../assets/js/domain/scada_carga_vista.js';
import { filasPeriodo } from '../assets/js/domain/scada_carga_periodo.js';
import { claveId } from '../assets/js/domain/scada_carga_csv.js';
import { TOP_HORAS } from '../assets/js/domain/scada_carga_importacion.js';
import { ventanaDeMes, horasMes } from '../assets/js/domain/scada_carga_series.js';
import { FAMILIAS, CODIGO } from '../assets/js/domain/scada_carga_config.js';


// ── Lista y periodo: dos niveles (110 kV → P, 13,8 kV → S) ────────────────────────────────────────────────────────────
const tx = { id: 'a', identificacion: { matricula: 'T3-X/X-DM1' }, ubicacion: { subestacion_nombre: 'DEMO UNO', zona: 'BOLIVAR' },
  electrico: { tension_primaria_kv: 110, tension_secundaria_kv: 13.8, corriente_nominal_primaria_a: 105, corriente_nominal_secundaria_a: 836.7 } };
const cid = claveId('EstDemo1', 'swTrafo3');
const red = (x) => Math.round(x * 1000) / 1000;
function nivel(valores, horas, servicio, unaFalta = 0) {
  const n = valores.length;
  const e = estadisticas(Float32Array.from(valores.length ? valores : [0]));
  const i = n ? { n, p50: red(e.p50), p95: red(e.p95), p98: red(e.p98), p99: red(e.p99), max: red(e.max), iMax: 0, prom: red(e.prom), unaFalta: Math.min(unaFalta, n) }
    : { n: 0, p50: null, p95: null, p98: null, p99: null, max: null, iMax: -1, prom: null, unaFalta: 0 };
  return { i, sost: null, horas, servicio, des: horas - servicio, cob: servicio > 0 ? n / servicio : null, sMax: null, sP99: null, rUI: 1, uProm: 13.6,
    sP: 1, flujoInverso: 0, desde: 0, top: [...Float32Array.from([...valores].sort((a, b) => b - a).slice(0, TOP_HORAS))] };
}
const serie = (a, n) => Array.from({ length: n }, (_, h) => Math.fround(a + (h % 20)));
const enServicio = () => ({ N110: nivel(serie(40, 500), 744, 708), N13_8: nivel(serie(400, 480), 744, 600) });
const enReserva = () => ({ N110: nivel(serie(1, 30).map((v) => Math.fround(1 + (v % 2))), 744, 744), N13_8: nivel([], 744, 120) });
function homologacion(extra) {
  const { filas } = fusionarHomologacion(leerFilasHomologacion([['SUBESTACION', 'MATRICULA', 'swTrafo'], ['DEMO UNO', 'T3-X/X-DM1', '/EstDemo1/swTrafo3']]).filas, null);
  const id = Object.keys(filas)[0];
  filas[id] = { ...filas[id], decision: { tipo: 'usar', clave: '/EstDemo1/swTrafo3', mapa: { N110: 'P', N13_8: 'S' }, niveles_vistos: ['N110', 'N13_8'], nota: 'unidad de reserva', avisos_vistos: [], ...extra } };
  return { filas };
}
const meses = ['2026-06', '2026-07', '2026-08'];
const catalogo = { meses: Object.fromEntries(meses.map((m) => [m, { completo: true }])), puntos: { [cid]: { niveles: { N110: {}, N13_8: {} }, meses } } };
const resumenes = { '2026-06': { mes: '2026-06', claves: { [cid]: enReserva() } }, '2026-07': { mes: '2026-07', claves: { [cid]: enReserva() } }, '2026-08': { mes: '2026-08', claves: { [cid]: enServicio() } } };
const lista = (h, m) => filasLista({ parque: [tx], homologacion: h, catalogo, resumenMes: resumenes[m] })[0];
const periodo = (h) => {
  const fpm = Object.fromEntries(meses.map((m) => [m, filasLista({ parque: [tx], homologacion: h, catalogo, resumenMes: resumenes[m] })]));
  return filasPeriodo({ parque: [tx], homologacion: h, catalogo, meses, resumenes, filasPorMes: fpm })[0];
};


const MARCA = { desde: '2026-01', hasta: '2026-07', fecha: '2027-01-02' };
describe('cifra provisional aceptada como firme por el Ingeniero', () => {
  test('la ventana manda: dentro rige, fuera no; mal escrita o con «no usar», nada', () => {
    const f = (d) => ({ decision: d });
    assert.ok(cifraAceptada(f({ tipo: 'usar', cifra_aceptada: MARCA }), '2026-01'));
    assert.ok(cifraAceptada(f({ tipo: 'usar', cifra_aceptada: MARCA }), '2026-07'));
    for (const m of ['2025-12', '2026-08', null, 'x']) assert.equal(cifraAceptada(f({ tipo: 'usar', cifra_aceptada: MARCA }), m), null);
    assert.equal(cifraAceptada(f({ tipo: 'no_usar', cifra_aceptada: MARCA }), '2026-03'), null);
    assert.equal(cifraAceptada(f({ tipo: 'usar', cifra_aceptada: { desde: '2026-01' } }), '2026-03'), null);
    assert.equal(cifraAceptada(f(null), '2026-03'), null);
  });
  test('un mes provisional sale firme con la MISMA cifra y su motivo a la vista', () => {
    const sin = lista(homologacion({}), '2026-06'); const con = lista(homologacion({ cifra_aceptada: MARCA }), '2026-06');
    assert.equal(sin.clase, 'provisional'); assert.equal(con.clase, 'firme'); assert.equal(con.firme, true);
    assert.equal(con.pct, sin.pct); assert.equal(con.crg, sin.crg);
    assert.deepEqual(con.aceptada.motivos, sin.motivos); assert.deepEqual(con.motivos, []);
    assert.ok(textoAceptada(con).includes(sin.motivos[0])); assert.equal(textoAceptada(sin), '');
    assert.equal(rotuloProvisional(con), 'cifra aceptada por el Ingeniero'); assert.equal(rotuloProvisional(sin), 'cifra provisional');
  });
  test('un mes que ya era firme no lleva el rótulo; un mes sin cifra sigue sin cifra', () => {
    const ago = lista(homologacion({ cifra_aceptada: { ...MARCA, hasta: '2026-12' } }), '2026-08');
    assert.equal(ago.clase, 'firme'); assert.equal(ago.aceptada, undefined);
    const jun = lista(homologacion({ unidad_reserva: true, cifra_aceptada: MARCA }), '2026-06');
    assert.equal(jun.clase, 'nulo'); assert.equal(jun.aceptada, undefined);
  });
  test('el periodo se acepta por su último mes', () => {
    const sin = periodo(homologacion({}));
    assert.equal(sin.clase, 'provisional');
    assert.equal(periodo(homologacion({ cifra_aceptada: MARCA })).clase, 'provisional', 'termina en agosto, fuera de la ventana');
    const con = periodo(homologacion({ cifra_aceptada: { ...MARCA, hasta: '2026-12' } }));
    assert.equal(con.clase, 'firme'); assert.equal(con.pct, sin.pct);
  });
  test('un mes que no se pudo leer no se acepta', () => {
    const fila = Object.values(homologacion({ cifra_aceptada: MARCA }).filas)[0];
    const b = { tx, fila, punto: catalogo.puntos[cid], resumenPorNivel: enReserva(), conteos: conteosHomologacion({ a: fila }), mesCifra: '2026-06' };
    assert.equal(calcularEquipo(b).clase, 'firme');
    assert.equal(calcularEquipo({ ...b, mesesFallidos: ['2026-05'] }).clase, 'provisional');
  });
});
