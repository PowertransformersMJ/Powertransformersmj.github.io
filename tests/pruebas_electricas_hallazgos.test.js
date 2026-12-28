// Casos reales que la revisión independiente encontró al separar NETA e IEEE (99 §285).
// Cada uno se mide por las TRES vías que ve el Ingeniero —la tarjeta del informe, el
// detalle del bloque y «Valores por prueba»— y las tres tienen que decir lo mismo.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { conCriterios, familiaCriterio } from '../assets/js/domain/pruebas_electricas_criterios.js';
import { medirBloque, completarInforme, soloAislamiento, soloCollar, unirTand } from '../assets/js/domain/pruebas_electricas_medicion.js';
import { familiaPrueba, tensionesKv, factorGohm } from '../assets/js/domain/pruebas_electricas_rotulos.js';
import { desbalancePorToma, desviacionPorFase } from '../assets/js/domain/pruebas_electricas_fases.js';
import { familiaMA, derivarTablaTAP, ordenarInformes, informeVigente, informesVigentes, informesSinDia, anoNoCuadra } from '../assets/js/domain/pruebas_electricas_bloques.js';
import { evaluarMultiNorma, segmentarPorCuerpo, deltaExternas, esEquipoNuevo, pruebasEditadas, claveFila, filasCorregidas } from '../assets/js/domain/pruebas_electricas_multinorma.js';
import { ESTADOS } from '../assets/js/domain/pruebas_electricas_semaforo.js';
import { minNetaGohm, sanitizarInforme } from '../assets/js/domain/pruebas_electricas_schema.js';
import { extraerMediciones, medicionesDelLector } from '../assets/js/domain/pruebas_electricas_extraccion.js';
import { analisisTendencia, anotarCambios, bloquesTendencia, resumenTendenciaParaIA } from '../assets/js/domain/pruebas_electricas_tendencia.js';
import { recomendarPrueba, accionPrueba } from '../assets/js/domain/pruebas_electricas_recomendaciones.js';
import { calificarPrueba, estadoInforme, estadoVigente, maloSinRepetir, lineaTiempoInformes } from '../assets/js/ui/pruebas/semaforo.js';
import { sinVeredicto } from '../assets/js/ui/pruebas/normas-html.js';
import { gruposDe, filaDe, peorCasoFila } from '../assets/js/ui/pruebas/tablas-pruebas-panel.js';
import { analizarExcitacion, evaluarPatron, esPeor, nivelDe } from '../assets/js/ui/pruebas/excitacion-panel.js';
import { analizarTand } from '../assets/js/ui/pruebas/tand-panel.js';

const { VERDE, AMBAR, NARANJA, ROJO, NEUTRAL, COMPARATIVO } = ESTADOS;
const pts = (o) => Object.entries(o).map(([x, y]) => (y && typeof y === 'object' ? { x, ...y } : { x, y }));
const serie = (nombre, o) => ({ nombre, puntos: pts(o) });
const bloque = (prueba, unidad, series, mas = {}) => ({ prueba, titulo: mas.titulo || prueba, unidad, series, ...mas });

const KVS = [110, 34.5, 13.8];
const tarjeta = (key, bloques, inf = {}, kvs = KVS) => calificarPrueba(key, completarInforme(inf, bloques, kvs), { minNeta: minNetaGohm(kvs[0]), kvs });
const detalle = (bloques, i = 0, kvs = KVS) => medirBloque(conCriterios({ bloques }, kvs).bloques[i]).mn;
const panel = (key, bloques, kvs = KVS) => {
  const inf = { ano: 2024, label: '2024', id: 'a', kvs, minNeta: minNetaGohm(kvs[0]), bloques };
  return [...gruposDe(key, [inf]).values()].flat().map((e) => filaDe(key, inf, e.a, e.bloque));
};
const nivel = (e) => (e ? e.nivel : null);
/** La tarjeta, el detalle y el panel dan ese estado. */
function lasTres(key, bloques, estado, { inf, kvs, i = 0 } = {}) {
  assert.equal(tarjeta(key, bloques, inf, kvs).estado, estado, 'tarjeta');
  assert.equal(detalle(bloques, i, kvs).consolidado, estado, 'detalle');
  const filas = panel(key, bloques, kvs);
  assert.equal(filas.reduce((a, f) => (nivel(f.ev.consolidado) > nivel(a) ? f.ev.consolidado : a), NEUTRAL), estado, 'valores por prueba');
}

describe('qué prueba es cada bloque: una sola función para todo el tablero', () => {
  test('capaciTANcia y reacTANcia no son tangente delta', () => {
    const casos = { capacitancia: null, reactancia_dispersion: 'reactancia', bushing_capacitancia: 'bushing', factor_potencia_aislamiento: 'tand', factor_potencia: 'tand', aislamiento_nucleo: 'nucleo', tan_delta: 'tand' };
    for (const [prueba, f] of Object.entries(casos)) {
      assert.equal(familiaPrueba({ prueba, series: [] }), f, prueba);
      assert.equal(familiaCriterio(prueba), f, prueba);
      assert.equal((familiaMA({ prueba, titulo: '', series: [] }) || {}).key === 'tand', f === 'tand', prueba);
    }
  });
  test('una capacitancia en pF queda sin veredicto y no ensucia el tan δ', () => {
    const cap = bloque('capacitancia', 'pF', [serie('10 kV', { CH: 3200, CHL: 7100 })]);
    assert.equal(tarjeta('tand', [cap]).estado, NEUTRAL);
    assert.equal(detalle([cap]), null);
    assert.equal(tarjeta('tand', [cap, bloque('tand', '%', [serie('10 kV', { CH: 0.3 })])]).estado, VERDE);
  });
});

describe('relación de transformación', () => {
  const fases = (o, mas) => bloque('relacion', '', ['A', 'B', 'C'].map((f, i) => serie('Fase ' + f, o[i])), mas);
  test('NETA: 0.64% entre bobinas adyacentes se investiga aunque ninguna pase de 0.5% del promedio', () => {
    const b = fases([{ 1: 7.0 }, { 1: 7.0 }, { 1: 7.045 }]);
    assert.ok(tarjeta('relacion', [b]).estado.nivel >= NARANJA.nivel);
    assert.ok(detalle([b]).consolidado.nivel >= NARANJA.nivel);
  });
  test('+0.45% y −0.45% cumplen contra la calculada, pero no entre sí', () => {
    const b = fases([0.45, -0.45, 0].map((d) => ({ 1: { y: 3.5 * (1 + d / 100), extra: { '%DIF': d } } })));
    const r = tarjeta('relacion', [b]);
    assert.ok(r.estado.nivel >= NARANJA.nivel, r.texto);
  });
  test('una toma sin %DIF también cuenta, y sin %DIF se usa la relación teórica', () => {
    const a = fases([{ 1: 3.5, 9: { y: 3.4, extra: { '%DIF': -0.04 } } }, { 1: 3.675, 9: { y: 3.4, extra: { '%DIF': -0.04 } } }, { 1: 3.5, 9: { y: 3.4, extra: { '%DIF': -0.04 } } }]);
    assert.ok(tarjeta('relacion', [a]).estado.nivel >= NARANJA.nivel);
    const t = { y: 3.61, extra: { 'Relación teórica': 3.5072 } };
    assert.equal(tarjeta('relacion', [fases([{ 1: t }, { 1: t }, { 1: t }])]).estado, ROJO);
  });
  test('en barra, el %DIF del informe manda sobre las fases iguales', () => {
    const b = bloque('relacion', '', [serie('AT/BT', { 'Fase A': { y: 7.97, extra: { '%DIF': 1.2 } }, 'Fase B': { y: 7.97, extra: { '%DIF': 0.1 } }, 'Fase C': { y: 7.97, extra: { '%DIF': 0.1 } } })], { grafica: 'barra' });
    lasTres('relacion', [b], ROJO);
  });
  test('sin la relación calculada, unas fases parejas no bastan para un verde', () => {
    const r = tarjeta('relacion', [fases([{ 1: 7 }, { 1: 7 }, { 1: 7 }])]);
    assert.notEqual(r.cuerpos.find((c) => c.id === 'NETA').opticas[0].estado, VERDE);
  });
  test('más de 0.5% ya no concluye «espira en corto» sin recalcular la teórica', () => {
    assert.match(recomendarPrueba('relacion', { estado: ROJO }), /te[oó]rica|placa|recalcul/i);
  });
});

describe('núcleo y reactancia: pruebas propias, con su número', () => {
  test('núcleo de 1200 MΩ cumple y no baja el aislamiento de los devanados', () => {
    const n = bloque('aislamiento_nucleo', 'MΩ', [serie('Núcleo–tierra', { '1 min': 1200 })]);
    const d = bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 20, 'MT-T': 22 })]);
    assert.equal(tarjeta('nucleo', [n, d]).estado, VERDE);
    assert.equal(detalle([n, d]).consolidado, VERDE);
    assert.equal(tarjeta('aislamiento', [n, d]).estado, VERDE);
    assert.equal(tarjeta('nucleo', [d]).estado, NEUTRAL);
  });
  test('núcleo de 200 MΩ: NETA investiga', () => {
    assert.equal(tarjeta('nucleo', [bloque('aislamiento_nucleo', 'MΩ', [serie('Núcleo–tierra', { '1 min': 200 })])]).estado, NARANJA);
  });
  test('reactancia 4% por encima de la placa → investigar; 1% → cumple', () => {
    const x = (y) => bloque('reactancia', '%', [serie('Equivalente trifásico', { 'AT-MT': { y, extra: { 'Placa (%)': 10 } } })]);
    assert.ok(tarjeta('reactancia', [x(10.4)]).estado.nivel >= NARANJA.nivel);
    assert.equal(tarjeta('reactancia', [x(10.1)]).estado, VERDE);
  });
});

describe('aislamiento: el mínimo es el de cada devanado y el índice cuenta donde venga', () => {
  test('una baja de 0.48 kV con 0.9 GΩ cumple; la alta sigue pidiendo 5', () => {
    const b = bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 20, 'BT-T': 0.9 })]);
    lasTres('aislamiento', [b], VERDE, { kvs: [34.5, 0.48] });
    const malo = bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 4, 'BT-T': 0.9 })]);
    lasTres('aislamiento', [malo], NARANJA, { kvs: [34.5, 0.48] });
  });
  test('la placa en voltios no se lee como kV', () => {
    assert.deepEqual(tensionesKv('480 / 208 V'), [0.48, 0.208]);
    assert.deepEqual(tensionesKv('110 / 34.5 / 13.8 kV'), [110, 34.5, 13.8]);
    assert.deepEqual(tensionesKv(null), []);
  });
  const sano = bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 20, 'MT-T': 22, 'BT-T': 18 })]);
  test('IP de 0.8 en su propio bloque → fuera de norma en las tres vías', () => {
    for (const ip of [bloque('ip', '', [serie('IP', { 'AT-T': 0.8 })]), bloque('aislamiento', '', [serie('DAR', { 'AT-T': 1.1 }), serie('IP', { 'AT-T': 0.8 })]),
      bloque('aislamiento', '', [serie('Valor', { 'AT-T': 0.8, 'MT-T': 2.1 })], { titulo: 'Índice de polarización' })]) lasTres('aislamiento', [sano, ip], ROJO);
  });
  test('IP solo en la columna de la tabla también cuenta', () => {
    lasTres('aislamiento', [{ ...sano, tabla: { columnas: ['Configuración', 'GΩ', 'IP'], filas: [['AT-T', 20, 0.8], ['MT-T', 22, 1.9]] } }], ROJO);
  });
  test('un IP en 0 (casilla vacía) o una «corriente de polarización» no son un índice', () => {
    for (const extra of [{ IP: 0 }, { 'Corriente de polarización (µA)': 0.25 }]) {
      lasTres('aislamiento', [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': { y: 20, extra }, 'MT-T': 22 })])], VERDE);
    }
  });
  test('MΩ escrito de cualquier forma se convierte', () => {
    for (const u of ['MΩ', 'M Ω', 'M\u2126', 'Megaohmios', 'megaohms']) {
      assert.equal(factorGohm(u), 0.001, u);
      lasTres('aislamiento', [bloque('aislamiento', u, [serie('1 min', { 'AT-T': 800 })])], NARANJA);
    }
  });
  test('en una curva contra el tiempo solo vale la lectura de 1 minuto', () => {
    const b = bloque('aislamiento', 'GΩ', [serie('AT–T', { 15: 3, 30: 4.5, 60: 8, 600: 14 })], { eje_x: 'Tiempo (s)' });
    lasTres('aislamiento', [b], VERDE);
    assert.deepEqual(soloAislamiento(b).series.flatMap((s) => s.puntos.map((p) => p.y)), [8]);
  });
});

describe('bujes: cada uno contra SU placa', () => {
  const buje = (o) => bloque('bushing', '%', [serie('Tan δ C1', o)]);
  const p = (y, placa) => ({ y, extra: placa ? { 'Tan δ placa (%)': placa, 'Cap. placa (pF)': 400, 'Cap. medida (pF)': 401 } : {} });
  test('un buje sin placa impide el verde aunque los demás la traigan', () => {
    lasTres('bushing', [buje({ H1: p(0.36, 0.35), H2: p(0.37, 0.35), H0: p(2.5) })], AMBAR);
    assert.match(tarjeta('bushing', [buje({ H1: p(0.36, 0.35), H0: p(2.5) })]).texto, /sin FP de placa/);
  });
  test('la placa también se lee de la tabla: 7 veces → retirar de servicio (IEEE)', () => {
    const tabla = { columnas: ['Buje', 'Cap. placa (pF)', 'Cap. medida (pF)', 'Tan δ placa (%)', 'Tan δ medida (%)'], filas: [['H1', 400, 452, 0.35, 2.45]] };
    lasTres('bushing', [{ ...buje({ H1: 2.45 }), tabla }], ROJO);
  });
  test('una serie llamada «C1» en % es el FP de C1, no la capacitancia', () => {
    const r = completarInforme({}, [bloque('bushing', '%', [serie('C1', { H1: 2.5 })])]);
    assert.equal(r.bushing.fp_max_pct, 2.5);
  });
  test('repartidos en dos bloques, las tarjetas también ven la placa', () => {
    const fp = bloque('bushing', '%', [serie('Tan δ', { H1: 0.35 }), serie('Tan δ placa', { H1: 0.36 })]);
    const c1 = bloque('buje_c1', 'pF', [serie('Cap. medida', { H1: 230 }), serie('Cap. placa', { H1: 229 })]);
    assert.equal(tarjeta('bushing', [fp, c1]).estado, VERDE);
    for (const i of [0, 1]) assert.equal(detalle([fp, c1], i).consolidado, VERDE, `bloque ${i}`);
  });
  test('la toma C2 no se juzga con el criterio de C1', () => {
    const c2 = bloque('bushing', '%', [serie('Tan δ', { H1: { y: 0.4, extra: { 'Cap. placa (pF)': 182.6, 'Cap. medida (pF)': 243 } } })], { titulo: 'FP de bujes AT (C2 - GST)' });
    assert.equal(tarjeta('bushing', [buje({ H1: p(0.36, 0.35) }), c2]).estado, VERDE);
  });
  test('0.4 veces la placa también se investiga (NETA mira los dos sentidos)', () => {
    lasTres('bushing', [buje({ H1: p(0.12, 0.30) })], NARANJA);
  });
});

describe('resistencia de devanados', () => {
  const [MT, BT] = [[161.4, 160.8, 161.5], [19.28, 19.31, 19.39]];
  test('MT y BT en un mismo bloque nunca se comparan entre sí', () => {
    const F = ['Fase A', 'Fase B', 'Fase C'], o = (v, k = (f) => f) => Object.fromEntries(F.map((f, i) => [k(f), v[i]]));
    for (const series of [
      [serie('MT', o(MT)), serie('BT', o(BT))],
      [serie('R', { ...o(MT, (f) => f + ' - MT'), ...o(BT, (f) => f + ' - BT') })],
      [...F.map((f, i) => serie('MT - ' + f, { Nominal: MT[i] })), ...F.map((f, i) => serie('BT - ' + f, { Nominal: BT[i] }))]
    ]) lasTres('resistencia', [bloque('resistencia', 'mΩ', series, { grafica: 'barra' })], VERDE);
  });
  test('los rótulos H1-H0, X1-X0 y «MT Fase A» también son fases', () => {
    for (const r of [['X1-X0', 'X2-X0', 'X3-X0'], ['MT Fase A', 'MT Fase B', 'MT Fase C']]) {
      const v = Object.fromEntries(r.map((x, i) => [x, [19, 19, 21][i]]));
      lasTres('resistencia', [bloque('resistencia', 'mΩ', [serie('R', v)], { grafica: 'barra' })], ROJO);
    }
  });
  test('el eje que repite la fase («MT - Fase A» con x = «MT-A») se compara igual: así viene el 450108', () => {
    const b = (pre, v) => v.map((y, i) => serie(`${pre} - Fase ${'ABC'[i]}`, { [`${pre}-${'ABC'[i]}`]: y }));
    lasTres('resistencia', [bloque('resistencia', 'mΩ', [...b('MT', MT), ...b('BT', BT)], { grafica: 'barra' })], VERDE);
    lasTres('resistencia', [bloque('resistencia', 'mΩ', [...b('MT', MT), ...b('BT', [19, 19, 21])], { grafica: 'barra' })], ROJO);
    const x = ['X0X1', 'X0X2', 'X0X3'].map((t, i) => serie(`BT - ${t.slice(0, 2)}-${t.slice(2)}`, { [`BT-${t}`]: [19.08, 19.09, 19.18][i] }));
    lasTres('resistencia', [bloque('resistencia', 'mΩ', x, { grafica: 'barra' })], VERDE);
  });
  test('la «Desviación (%)» del laboratorio no reemplaza el desbalance entre fases', () => {
    const e = { extra: { 'Desviación (%)': 0.3 } };
    lasTres('resistencia', [bloque('resistencia', 'Ω', [serie('Fase A', { 1: { y: 1, ...e } }), serie('Fase B', { 1: { y: 1, ...e } }), serie('Fase C', { 1: { y: 1.06, ...e } })])], ROJO);
  });
  test('una lectura dudosa no tapa un devanado que está fuera', () => {
    const r = calificarPrueba('resistencia', { resistencia: [{ devanado: 'AT', delta_max_pct: 8 }, { devanado: 'MT', delta_max_pct: 0.5, verificar: true }] });
    assert.equal(r.estado, ROJO);
    assert.match(r.texto, /por verificar/);
    assert.equal(calificarPrueba('resistencia', { resistencia: [{ devanado: 'MT', delta_max_pct: 0.5, verificar: true }] }).estado, AMBAR);
  });
  test('1.6% entre fases: cumple 2%, y NETA avisa del 1% con cambiador bajo carga', () => {
    const neta = tarjeta('resistencia', [], { resistencia: [{ devanado: 'AT', delta_max_pct: 1.6 }] }).cuerpos.find((c) => c.id === 'NETA');
    assert.equal(neta.estado, VERDE);
    assert.ok(neta.opticas.some((o) => /7\.12\.3/.test(o.clausula) && /1\s*%/.test(o.umbral)));
  });
});

describe('corriente de excitación', () => {
  const tri = (pre, [a, b, c]) => [['A', a], ['B', b], ['C', c]].map(([f, y]) => serie(`${pre}Fase ${f}`, { 1: y }));
  test('AT y MT en un mismo bloque: cuenta el peor, no el último', () => {
    lasTres('excitacion', [bloque('excitacion', 'mA', [...tri('AT - ', [30, 15, 18]), ...tri('MT - ', [170, 120, 169])])], NARANJA);
  });
  test('si falta la fase A no se compara la central con la C', () => {
    assert.equal(deltaExternas({ B: 21, C: 29 }, [21, 29]), null);
    const b = bloque('excitacion', 'mA', [serie('Fase A', { 1: 28 }), serie('Fase B', { 1: 20, 2: 21 }), serie('Fase C', { 1: 28, 2: 29 })]);
    lasTres('excitacion', [b], VERDE);
    assert.deepEqual(desbalancePorToma('excitacion', b).map((d) => String(d.x)), ['1']);
  });
  test('el Δ% guardado de un informe viejo cede ante las fases', () => {
    const inf = sanitizarInforme({ ano: 2020, excitacion: { delta_ext_pct: 5, fases: [{ fase: 'A', valor: 20 }, { fase: 'B', valor: 19 }, { fase: 'C', valor: 17 }] } });
    assert.ok(calificarPrueba('excitacion', inf).estado.nivel >= NARANJA.nivel);
  });
  test('el panel no aprueba con el promedio si una toma está en 12%', () => {
    const mala = evaluarPatron({ A: 11.36, B: 6, C: 10 }), buena = evaluarPatron({ A: 10, B: 6, C: 10.2 });
    assert.ok(esPeor(mala, buena) && !esPeor(buena, mala));
    const rep = { id: 'r', label: '2024', config: '' };
    const r = analizarExcitacion([{ rep, nivel: 'AT', tap: 4, fases: { A: 10.08, B: 6, C: 10.19 }, ev: mala }]);
    assert.equal(r.hallazgos.length, 1);
    assert.equal(r.hallazgos[0].tap, 4);
  });
  test('sin las fases, NETA dice «falta el dato», no «solo compara»', () => {
    const neta = calificarPrueba('excitacion', { excitacion: { delta_ext_pct: 3 } }).cuerpos.find((c) => c.id === 'NETA');
    assert.equal(neta.estado.nivel, -1);
    assert.equal(sinVeredicto(neta), 'falta el dato');
    assert.equal(sinVeredicto(segmentarPorCuerpo(evaluarMultiNorma('sfra', null))[0]), 'solo compara');
  });
  test('el 10% de IEEE dice que es para núcleos de 3 columnas', () => {
    const o = evaluarMultiNorma('excitacion', 12, { forma: 'LHL' }).opticas.find((x) => x.cuerpo === 'IEEE');
    assert.match(o.umbral, /3 columnas/);
  });
});

describe('collar, tan δ y pruebas sin número', () => {
  test('0.25 W son 250 mW: investigar', () => {
    const b = bloque('collar', 'W', [serie('Pérdidas', { H1: 0.25 })]);
    lasTres('collar', [b], NARANJA);
    assert.equal(soloCollar(b).unidad, 'mW');
  });
  test('0.504% no se redondea a 0.50', () => {
    const b = bloque('tand', '%', [serie('2 kV', { CH: 0.3, CHL: 0.31 }), serie('10 kV', { CH: 0.504, CHL: 0.31 })]);
    lasTres('tand', [b], NARANJA);
  });
  test('0.45%: cumple a 110 kV; a 230 kV IEEE pide investigar', () => {
    const b = bloque('tand', '%', [serie('10 kV', { CH: 0.45 })]);
    lasTres('tand', [b], VERDE);
    lasTres('tand', [b], NARANJA, { kvs: [230, 34.5] });
  });
  test('SFRA y DRM quedan en gris aunque el laboratorio ponga «Normal»', () => {
    const drm = calificarPrueba('drm', { drm: { tiempo_min_ms: 35, tiempo_max_ms: 80 } });
    assert.equal(drm.estado, COMPARATIVO);
    assert.match(drm.texto, /fuera de la referencia/);
    const inf = { tand: [{ valor_pct: 0.3 }], drm: { tiempo_min_ms: 38, tiempo_max_ms: 62 } };
    assert.equal(estadoInforme(inf), VERDE);
  });
});

describe('informes del mismo año: todos miran el mismo', () => {
  const ene = { id: 'e', ano: 2024, fecha: '19/01/2024', tand: [{ valor_pct: 0.3 }] };
  const jun = { id: 'j', ano: 2024, fecha: '10/06/2024', tand: [{ valor_pct: 1.4 }] };
  const sfra = { id: 's', ano: 2024, fecha: '19/01/2024' };
  test('manda la fecha, no el orden en que llegan', () => {
    for (const l of [[ene, jun], [jun, ene]]) {
      assert.deepEqual(ordenarInformes(l).map((i) => i.id), ['e', 'j']);
      assert.equal(estadoVigente(l), ROJO);
      assert.equal(lineaTiempoInformes(l).find((n) => n.vigente).estado, ROJO);
    }
  });
  test('un libro que solo trae SFRA no es el que dice cómo está la unidad', () => {
    for (const l of [[ene, sfra], [sfra, ene]]) assert.equal(informeVigente(l).id, 'e');
    assert.equal(informeVigente([sfra]).id, 's');
    assert.equal(informeVigente([]), null);
  });
});

describe('varios informes el mismo día: cuentan todos', () => {
  const delta = { id: 'd', ano: 2024, fecha: '19/01/2024', config: 'delta', relacion: [{ desviacion_pct: 0.1 }], resistencia: [{ delta_max_pct: 0.4 }], aislamiento: [{ gohm: 8.98 }] };
  const estrella = { id: 'y', ano: 2024, fecha: '19/01/2024', config: 'estrella', tand: [{ valor_pct: 0.5128 }] };
  const sfra = { id: 's', ano: 2024, fecha: '19/01/2024', config: 'SFRA delta' };
  const viejo = { id: 'v', ano: 2023, fecha: '10/11/2023', tand: [{ valor_pct: 1.4 }], relacion: [{ desviacion_pct: 1.26 }] };
  const ordenes = [[viejo, delta, estrella, sfra], [sfra, estrella, delta, viejo], [estrella, viejo, sfra, delta]];
  test('la tan δ por investigar de uno no se pierde porque el otro traiga más pruebas', () => {
    for (const l of ordenes) {
      assert.equal(informeVigente(l).id, 'd');
      assert.deepEqual(informesVigentes(l).map((i) => i.id).sort(), ['d', 's', 'y']);
      assert.equal(informesVigentes(l)[0].id, 'd');
      assert.equal(estadoVigente(l), NARANJA);
    }
  });
  test('un informe de otra fecha no se mezcla, por malo que sea', () => {
    for (const l of [[viejo, delta], [delta, viejo]]) {
      assert.deepEqual(informesVigentes(l).map((i) => i.id), ['d']);
      // La relación sí se repitió, y bien. La tan δ de 1.4 % no: quita el verde, sin pasar por la de hoy.
      assert.deepEqual([...maloSinRepetir(l)].map(([k, m]) => [k, m.inf.id, m.estado]), [['tand', 'v', ROJO]]);
      assert.equal(estadoVigente(l), AMBAR);
    }
    assert.deepEqual(informesVigentes([]), []);
    assert.deepEqual(informesVigentes([sfra]).map((i) => i.id), ['s']);
  });
  test('la línea de tiempo marca los del día que califican algo, no el SFRA', () => {
    for (const l of ordenes) assert.deepEqual(lineaTiempoInformes(l).filter((n) => n.vigente).map((n) => n.estado).sort((a, b) => a.nivel - b.nivel), [VERDE, NARANJA]);
  });
  test('la tendencia toma el peor de los dos como último dato, en cualquier orden', () => {
    const y2 = { ...estrella, relacion: [{ desviacion_pct: 0.7 }] };
    for (const l of [[viejo, delta, y2], [y2, delta, viejo]]) {
      const m = analisisTendencia(l).find((x) => x.key === 'relacion');
      assert.equal(m.vigente, 0.7);
      assert.equal(m.estado, calificarPrueba('relacion', y2).estado);
      // Se compara con la fecha anterior (1.26 %), no con el otro informe del mismo día.
      assert.equal(m.previo, 1.26);
      assert.equal(m.tendencia, 'mejora');
      assert.equal(m.cambios.length, 1);
    }
  });
});

describe('lo malo que nadie repitió quita el verde (99 §287)', () => {
  const inf = (id, fecha, mas) => ({ id, ano: Number(fecha.slice(-4)), fecha, ...mas });
  const hoy = inf('h', '19/01/2024', { tand: [{ valor_pct: 0.3 }] });
  const rel = (id, fecha, pct, mas) => inf(id, fecha, { relacion: [{ desviacion_pct: pct }], ...mas });
  // Cada caso se mira en los dos órdenes de llegada.
  const da = (estado, ids, ...l) => { for (const o of [l, l.slice().reverse()]) { assert.deepEqual([...maloSinRepetir(o)].map(([k, m]) => `${k}:${m.inf.id}`), ids); assert.equal(estadoVigente(o), estado); } };
  test('cuenta el último resultado de cada prueba, no el peor de la historia', () => {
    da(AMBAR, ['relacion:a'], hoy, rel('a', '09/11/2023', 1.26));
    da(VERDE, [], hoy, rel('a', '09/11/2022', 1.26), rel('b', '09/11/2023', 0.1)); // se repitió y salió bien
    da(AMBAR, ['relacion:b'], hoy, rel('a', '09/11/2022', 0.1), rel('b', '09/11/2023', 1.26));
    da(VERDE, [], { ...hoy, relacion: [{ desviacion_pct: 0.1 }] }, rel('a', '09/11/2023', 1.26));
    da(AMBAR, ['relacion:b'], hoy, rel('a', '09/11/2023', 0.1), rel('b', '09/11/2023', 1.26)); // el peor de ese día
  });
  test('lo que solo pedía vigilar no se arrastra, y lo de hoy manda si es peor', () => {
    da(VERDE, [], hoy, inf('a', '09/11/2023', { bushing: { fp_max_pct: 0.5 } })); // sin placa: «verificar»
    da(NARANJA, ['relacion:a'], { ...hoy, tand: [{ valor_pct: 0.6 }] }, rel('a', '09/11/2023', 1.26));
  });
  test('un buje repetido sin dato de placa no borra el que estaba fuera de norma', () => {
    const malo = inf('a', '09/11/2022', { bushing: { fp_max_pct: 1, fp_ratio_placa_max: 3.3 } }), sinPlaca = { fp_max_pct: 0.5 };
    assert.equal(calificarPrueba('bushing', malo).estado, ROJO);
    da(AMBAR, ['bushing:a'], hoy, malo, inf('b', '09/11/2023', { bushing: sinPlaca }));
    da(AMBAR, ['bushing:a'], hoy, malo, inf('b', '09/11/2023', { bushing: sinPlaca, sin_detalle: true }));
    da(VERDE, [], hoy, malo, inf('b', '09/11/2023', { bushing: { fp_max_pct: 0.3, fp_ratio_placa_max: 1, dfp_placa_max_pct: 0, dc1_max_pct: 0.5 } }));
  });
  test('el detalle sin leer tampoco limpia cuando el resumen ya daba «vigilar»', () => {
    const exc = (id, fecha, v, mas) => inf(id, fecha, { excitacion: { fases: v.map((valor, i) => ({ fase: 'ABC'[i], valor })) }, ...mas });
    const malo = exc('a', '09/11/2022', [10, 7, 19]), raro = exc('b', '09/11/2023', [10, 14, 10.3]);
    assert.equal(calificarPrueba('excitacion', raro).estado, AMBAR);
    da(AMBAR, ['excitacion:a'], hoy, malo, { ...raro, sin_detalle: true });
    da(VERDE, [], hoy, malo, raro); // leído completo, sí es una repetición
  });
  test('un resultado malo en duda también avisa, y se sabe que está en duda', () => {
    const duda = (...l) => [...maloSinRepetir(l).values()].map((m) => m.enDuda);
    const res = inf('b', '09/11/2023', { resistencia: [{ devanado: 'AT', delta_max_pct: 9, verificar: true }] });
    da(AMBAR, ['resistencia:b'], hoy, inf('a', '09/11/2022', { resistencia: [{ devanado: 'AT', delta_max_pct: 0.5 }] }), res);
    assert.deepEqual(duda(hoy, res), [true]);
    assert.deepEqual(duda(rel('h', '19/01/2024', 0.1), inf('b', '09/11/2023', { tand: [{ code: 'CH', valor_pct: 1.4 }], pdf: { estado: 'extraido' } })), [true]);
    assert.deepEqual(duda(hoy, rel('b', '09/11/2023', 1.26)), [false]);
    assert.deepEqual(duda(hoy, rel('b', '09/11/2023', 1.26, { sin_detalle: true })), [true]);
    assert.deepEqual(duda(hoy, rel('b', '09/11/2023', 1.26, { sin_detalle: true }), rel('c', '09/11/2023', 1.26)), [false]); // el mismo día otro lo trae firme
  });
  test('repetirla sin la referencia con que se compara no la limpia, ni hoy ni en medio', () => {
    const fases = ['A', 'B', 'C'].map((fase) => ({ fase, valor: 3.25 })), rea = (difPlaca, v) => ({ medido: { reactancia: { difPlaca, valores: { 'AT-BT|1||': v }, ...(difPlaca == null ? { cambios: { 'AT-BT|1||': 0 } } : {}) } } });
    for (const [k, malo, otra, bien] of [
      ['relacion', { relacion: [{ desviacion_pct: 2 }] }, { relacion: [{ fases }] }, { relacion: [{ fases, desviacion_pct: 0.1 }] }],
      ['reactancia', rea(8, 10.8), rea(null, 10.8), rea(1, 10.8)],
      ['aislamiento', { aislamiento: [{ gohm: 0.5 }] }, { ip_min: 2.1 }, { aislamiento: [{ gohm: 12 }], ip_min: 2.1 }]
    ]) {
      assert.ok(calificarPrueba(k, malo).estado.nivel >= NARANJA.nivel, k);
      assert.equal(calificarPrueba(k, otra).estado, VERDE, k); // sola, no trae nada malo
      const a = inf('a', '09/11/2022', malo);
      da(AMBAR, [`${k}:a`], hoy, a, inf('b', '09/11/2023', otra));
      da(AMBAR, [`${k}:a`], { ...hoy, ...otra }, a);
      da(VERDE, [], hoy, a, inf('b', '09/11/2023', bien));
      da(VERDE, [], { ...hoy, ...bien }, a);
      da(VERDE, [], hoy, inf('b', '09/11/2023', otra));
    }
  });
  test('dos informes del mismo mes sin día, escrito distinto: cuenta el peor, lleguen como lleguen', () => {
    da(AMBAR, ['relacion:a'], hoy, { ...rel('a', '01/03/2022', 1.26), fecha: 'Marzo de 2022' }, { ...rel('b', '01/03/2022', 0.1), fecha: '03/2022' });
    for (const f of ['2022-03', '2022/03', '03 / 2022', 'Marzo de 2022.', 'Fecha: Marzo de 2022', 'Mes de marzo de 2022', '03–2022']) {
      da(AMBAR, ['relacion:a'], hoy, { ...rel('a', '01/03/2022', 1.26), fecha: f }, rel('b', '15/02/2022', 0.1));
      da(VERDE, [], hoy, { ...rel('a', '01/03/2022', 0.1), fecha: f }, rel('b', '15/02/2022', 1.26));
    }
    // Y si son los últimos, cuentan los dos: antes mandaba el que llegara de segundo.
    da(ROJO, [], { ...rel('a', '01/03/2024', 1.26), fecha: 'Marzo de 2024' }, { ...rel('b', '01/03/2024', 0.1), fecha: '03/2024' });
  });
  test('una lectura sin confirmar en medio no borra lo malo de antes', () => {
    const malo = rel('a', '09/11/2022', 1.26);
    da(AMBAR, ['relacion:a'], hoy, malo, inf('b', '09/11/2023', { sin_confirmar: { relacion: 0.1 } }));
    da(AMBAR, ['relacion:a'], hoy, malo, rel('b', '09/11/2023', 0.1, { sin_detalle: true }));
    const res = (id, fecha, pct, mas) => inf(id, fecha, { resistencia: [{ devanado: 'AT', delta_max_pct: pct, ...mas }] });
    da(AMBAR, ['resistencia:a'], hoy, res('a', '09/11/2022', 9), res('b', '09/11/2023', 0.5, { verificar: true }));
  });
  test('un informe sin día del mismo año ni acusa ni limpia: se avisa aparte', () => {
    da(VERDE, [], hoy, { id: 'x', ano: 2024, fecha: '', relacion: [{ desviacion_pct: 1.26 }] });
    da(AMBAR, ['relacion:a'], hoy, { id: 'x', ano: 2024, fecha: '', relacion: [{ desviacion_pct: 0.1 }] }, rel('a', '09/11/2023', 1.26));
    da(AMBAR, ['relacion:x'], hoy, { id: 'x', ano: 2022, fecha: '2022', relacion: [{ desviacion_pct: 1.26 }] });
  });
  test('sin informes, o solo con SFRA, no inventa nada', () => {
    da(NEUTRAL, []);
    da(NEUTRAL, [], inf('s', '19/01/2024', { config: 'SFRA' }));
  });
});

describe('varios informes el mismo día: fechas, dudas y detalle sin leer', () => {
  const inf = (id, fecha, mas) => ({ id, ano: 2024, fecha, ...mas });
  const dorden = (a, b, ver) => { for (const l of [[a, b], [b, a]]) ver(l); };
  const tend = (l, key) => analisisTendencia(l).find((m) => m.key === key);
  test('la fecha escrita de otra forma no deja por fuera a un informe del mismo día', () => {
    for (const f of ['19/01/24', '19-ene-2024', '2024-01-19 08:30']) {
      dorden(inf('d', '19/01/2024', { relacion: [{ desviacion_pct: 0.1 }], aislamiento: [{ gohm: 8.98 }] }), inf('y', f, { tand: [{ valor_pct: 0.5128 }] }), (l) => assert.equal(estadoVigente(l), NARANJA, f));
    }
  });
  test('dos meses distintos sin día no son el mismo día', () => {
    for (const [antes, despues] of [['Marzo de 2024', 'Agosto de 2024'], ['19/01/24', '10/11/24'], ['10-ene-2024', '20-nov-2024']]) {
      dorden(inf('a', antes, { tand: [{ valor_pct: 1.35 }] }), inf('b', despues, { tand: [{ valor_pct: 0.3 }] }), (l) => {
        assert.deepEqual(informesVigentes(l).map((i) => i.id), ['b'], antes);
        assert.equal(estadoVigente(l), VERDE);
        assert.equal(tend(l, 'tand').tendencia, 'mejora');
      });
    }
  });
  test('dos años con el mismo texto en la fecha no son el mismo día', () => {
    for (const f of ['No indica', 's/f', 'Mayo', '15/03']) {
      const l = [[2018, 0.12], [2021, 0.28], [2024, 0.44]].map(([ano, v]) => ({ id: String(ano), ano, fecha: f, tand: [{ valor_pct: v }] }));
      for (const o of [l, l.slice().reverse()]) {
        assert.deepEqual(informesVigentes(o).map((i) => i.id), ['2024'], f);
        assert.deepEqual([tend(o, 'tand').previo, tend(o, 'tand').tendencia], [0.28, 'empeora'], f);
      }
    }
    dorden(inf('a', 's/f', { tand: [{ valor_pct: 0.3 }] }), inf('b', 's/f', { tand: [{ valor_pct: 0.6 }] }), (l) => assert.equal(estadoVigente(l), NARANJA));
  });
  test('el año mal escrito no separa dos informes con la misma fecha', () => {
    const l = [inf('d', '19/01/2024', { tand: [{ valor_pct: 0.3 }] }), { ...inf('y', '19/01/2024', { tand: [{ valor_pct: 0.5128 }] }), ano: 2023 }, inf('m', '10/01/2024', { tand: [{ valor_pct: 0.2 }] })];
    for (const o of [l, l.slice().reverse()]) { assert.equal(estadoVigente(o), NARANJA); assert.equal(tend(o, 'tand').estado, NARANJA); }
  });
  test('el que no trae el día no se cuenta, pero se avisa', () => {
    const d = inf('d', '19/01/2024', { tand: [{ valor_pct: 0.3 }] });
    for (const f of ['', 'Enero de 2024', 'No indica']) dorden(d, inf('y', f, { tand: [{ valor_pct: 0.6 }] }), (l) => assert.deepEqual(informesSinDia(l).map((i) => i.id), ['y'], f));
    for (const y of [inf('y', 'Mayo de 2024', {}), inf('y', '10/01/2024', {}), { ...inf('y', '', {}), ano: 2023 }]) dorden(d, y, (l) => assert.deepEqual(informesSinDia(l), []));
    assert.deepEqual(informesSinDia([inf('a', '', {}), inf('b', '', {})]), []);
    // Aunque el vigente tampoco lo traiga: uno dice el mes y el otro nada.
    for (const f of ['Marzo de 2024', '03/2024']) dorden(inf('y', '', { tand: [{ valor_pct: 1.4 }] }), inf('m', f, { collar: { max_mw: 30 } }), (l) => assert.deepEqual([informeVigente(l).id, informesSinDia(l).map((i) => i.id)], ['m', ['y']], f));
  });
  test('con el año mal guardado, la flecha y la proyección dicen lo mismo', () => {
    dorden({ id: 'a', ano: 2023, fecha: '10/05/2023', tand: [{ valor_pct: 0.32 }] }, { id: 'b', ano: 2022, fecha: '12/06/2024', tand: [{ valor_pct: 0.46 }] }, (l) => {
      const m = tend(l, 'tand');
      assert.equal(m.tendencia, 'empeora');
      assert.match(m.proyeccion.texto, /llegaría al valor de investigar/);
      assert.deepEqual(m.puntos.map((p) => p.x), [2023, 2024]);
    });
  });
  test('si el año guardado no es el de la fecha, se avisa', () => {
    assert.deepEqual([['19/01/2004', 2024], ['19/01/2024', 2024], ['19/01/2024', '2024'], ['19/01/2024', null], ['Mayo', 2024], ['', 2024]].map(([fecha, ano]) => anoNoCuadra({ fecha, ano })), [true, false, false, false, false, false]);
  });
  test('la duda de un informe no baja la medición del otro, ni se le cuelga', () => {
    const v = { id: 'v', ano: 2022, fecha: '10/05/2022', tand: [{ valor_pct: 0.3 }] };
    const sinIA = (pct) => inf('d', '19/01/2024', { config: 'delta', tand: [{ valor_pct: pct }], pdf: { estado: 'extraido' } });
    dorden(sinIA(0.2), inf('y', '19/01/2024', { config: 'estrella', tand: [{ valor_pct: 0.49 }] }), (l) => {
      const m = tend([v, ...l], 'tand');
      assert.deepEqual([m.estado, m.porConfirmar, m.tendencia, m.delta], [AMBAR, true, 'empeora', 0.19]);
      assert.deepEqual(resumenTendenciaParaIA([v, ...l])[0].puntos.map((p) => p.y), [0.3, 0.49]);
    });
    dorden(sinIA(0.3), inf('y', '19/01/2024', { config: 'estrella', tand: [{ valor_pct: 0.6 }] }), (l) => assert.deepEqual([tend(l, 'tand').estado, tend(l, 'tand').porConfirmar], [NARANJA, false]));
    dorden(sinIA(0.3), inf('y', '19/01/2024', { sin_detalle: true }), (l) => assert.deepEqual([tend(l, 'tand').estado, tend(l, 'tand').porConfirmar], [AMBAR, true]));
  });
  test('cada norma muestra su peor resultado del día, y la gráfica no aprueba lo que la tabla rechaza', () => {
    // Uno falla por NETA (3 GΩ) y el otro por IEEE (IP 1.05): se ven las dos.
    const a = inf('a', '19/01/2024', { config: 'delta', aislamiento: [{ gohm: 20 }], ip_min: 1.05 }), b = inf('b', '19/01/2024', { config: 'estrella', aislamiento: [{ gohm: 3 }], ip_min: 2.3 });
    dorden(a, b, (l) => assert.deepEqual(segmentarPorCuerpo(tend(l, 'aislamiento')).map((c) => [c.id, c.estado]), [['NETA', NARANJA], ['IEEE', NARANJA]]));
    dorden(inf('a', '19/01/2024', { aislamiento: [{ gohm: 20 }] }), inf('b', '19/01/2024', { ip_min: 0.92 }), (l) => {
      const g = bloquesTendencia(l).find((x) => x.prueba === 'aislamiento');
      assert.equal(medirBloque(g).mn.consolidado, tend(l, 'aislamiento').estado);
      assert.equal(g.evaluado.inf.id, 'b');
    });
  });
  test('si falta leer uno, el verde de otro no aprueba la unidad', () => {
    const sano = inf('d', '19/01/2024', { tand: [{ valor_pct: 0.3 }] });
    dorden(sano, inf('y', '19/01/2024', { sin_detalle: true }), (l) => { assert.equal(estadoVigente(l), AMBAR); assert.equal(tend(l, 'tand').estado, AMBAR); });
    // Uno más nuevo sin leer: el verde del anterior ya no vale. Uno más viejo no estorba.
    dorden(sano, inf('y', '20/06/2024', { sin_detalle: true }), (l) => { assert.equal(estadoVigente(l), AMBAR); assert.equal(tend(l, 'tand').estado, AMBAR); });
    dorden(sano, inf('y', '10/01/2024', { sin_detalle: true }), (l) => assert.equal(estadoVigente(l), VERDE));
    // Lo que ya está mal no se suaviza ni se tapa.
    for (const f of ['19/01/2024', '20/06/2024']) dorden(inf('d', '19/01/2024', { tand: [{ valor_pct: 1.4 }] }), inf('y', f, { sin_detalle: true }), (l) => assert.equal(estadoVigente(l), ROJO));
  });
  test('una lectura en duda pesa igual en el estado y en la tendencia', () => {
    const limpio = inf('d', '19/01/2024', { resistencia: [{ delta_max_pct: 0.9 }], relacion: [{ desviacion_pct: 0.1 }], tand: [{ code: 'CH', valor_pct: 0.3 }] });
    for (const [key, mas] of [['resistencia', { resistencia: [{ delta_max_pct: 0.4, verificar: true }] }], ['relacion', { sin_confirmar: { relacion: 0.7 } }], ['tand', { tand: [{ code: 'CH', valor_pct: 0.2 }], pdf: { estado: 'extraido' } }]]) {
      dorden(limpio, inf('y', '19/01/2024', mas), (l) => { assert.equal(estadoVigente(l), AMBAR, key); assert.equal(tend(l, key).estado, AMBAR, key); });
    }
  });
  test('la reactancia se compara con la fecha anterior, no con el otro informe del día', () => {
    const x = (id, fecha, v, kv = 110) => ({ id, ano: Number(fecha.slice(-4)), fecha, identidad: { tensiones: `${kv} / 13.8 kV` }, medido: { reactancia: { valores: { 'AT-BT|1||': v } } } });
    const cambios = (l) => { anotarCambios(l); return Object.fromEntries(l.map((i) => [i.id, Object.values(i.medido.reactancia.cambios || {})[0] ?? null])); };
    const v = x('v', '10/05/2022', 10), a = x('a', '19/01/2024', 10.19), b = x('b', '19/01/2024', 10.38);
    for (const l of [[v, a, b], [b, a, v], [a, v, b]]) {
      assert.deepEqual(cambios(l), { v: null, a: 1.9, b: 3.8 });
      assert.equal(estadoVigente(l), NARANJA);
      const m = tend(l, 'reactancia');
      assert.deepEqual([m.estado, m.delta, m.tendencia], [NARANJA, 3.8, 'empeora']);
    }
    assert.deepEqual(cambios([a, b]), { a: null, b: null });
    // El móvil: a 66 kV no cambió y a 110 kV sí. La tendencia dice el cambio, no el 0 %.
    const l = [x('d1', '10/05/2022', 10.5, 66), x('y1', '10/05/2022', 10, 110), x('d2', '19/01/2024', 10.5, 66), x('y2', '19/01/2024', 10.4, 110)];
    for (const o of [l, l.slice().reverse()]) { cambios(o); assert.deepEqual([tend(o, 'reactancia').delta, tend(o, 'reactancia').tendencia], [4, 'empeora']); }
  });
  test('a la IA que redacta le llega un dato por fecha', () => {
    const d = inf('d', '19/01/2024', { config: 'delta', tand: [{ valor_pct: 0.2 }] }), y = inf('y', '19/01/2024', { config: 'estrella', tand: [{ valor_pct: 0.45 }] });
    dorden(d, y, (l) => {
      assert.deepEqual(resumenTendenciaParaIA(l), []);
      const [m] = resumenTendenciaParaIA([...l, { id: 'v', ano: 2022, fecha: '10/05/2022', tand: [{ valor_pct: 0.3 }] }]);
      assert.deepEqual(m.puntos.map((p) => p.y), [0.3, 0.45]);
    });
  });
});

describe('dos informes del mismo día no son una evolución', () => {
  test('sin otra fecha no hay tendencia, y manda el peor aunque los dos cumplan', () => {
    const dia = (id, config, pct) => ({ id, ano: 2024, fecha: '19/01/2024', config, tand: [{ valor_pct: pct }] });
    for (const l of [[dia('a', 'delta', 0.2), dia('b', 'estrella', 0.4)], [dia('b', 'estrella', 0.4), dia('a', 'delta', 0.2)]]) {
      const m = analisisTendencia(l).find((x) => x.key === 'tand');
      assert.deepEqual([m.vigente, m.previo, m.tendencia, m.cambios.length, m.puntos.length], [0.4, null, null, 0, 2]);
    }
  });
});

describe('tendencia: el texto no contradice el veredicto', () => {
  const docs = (key, vs) => vs.map((v, i) => ({ id: String(i), ano: 2021 + i, ...({
    excitacion: { excitacion: { delta_ext_pct: v } }, resistencia: { resistencia: [{ delta_max_pct: v }] },
    aislamiento: { aislamiento: [{ gohm: v }] }, collar: { collar: { max_mw: v } }, tand: { tand: [{ valor_pct: v }] } })[key] }));
  const de = (key, vs) => analisisTendencia(docs(key, vs), { minClase: 5, kvs: KVS }).find((m) => m.key === key);
  test('«investigar» no se proyecta como «fuera de norma»', () => {
    for (const [k, vs] of [['excitacion', [2, 8, 16]], ['resistencia', [0.5, 1, 3]], ['aislamiento', [20, 10, 4]], ['collar', [40, 80, 120]]]) {
      const m = de(k, vs);
      assert.equal(m.estado, NARANJA, k);
      assert.ok(m.proyeccion && !/fuera de norma|correctiva/i.test(m.proyeccion.texto), `${k}: ${m.proyeccion && m.proyeccion.texto}`);
    }
  });
  test('tan δ de 0.70%: ya pasó la guía de 0.5%, y la IA se entera', () => {
    const m = de('tand', [0.55, 0.7]);
    assert.doesNotMatch(m.proyeccion.texto, /cruzaría/);
    const t = resumenTendenciaParaIA(docs('tand', [0.55, 0.7])).find((x) => /tan|potencia/i.test(x.metrica));
    assert.deepEqual([t.guia, t.limite], [0.5, 1]);
  });
});

describe('la tabla y la gráfica de desviación', () => {
  test('AT y MT como series no llevan columna de desviación entre ellas', () => {
    const t = derivarTablaTAP(bloque('tand', '%', [serie('2 kV', { CH: 0.3, CL: 0.2 }), serie('10 kV', { CH: 0.31, CL: 0.2 })]));
    assert.ok(!t || !t.columnas.some((c) => /desviaci/i.test(c)));
  });
  test('la relación se grafica contra la teórica cuando el informe la trae', () => {
    const x = (y) => ({ 1: { y, extra: { 'Relación teórica': 3.5 } } });
    const d = desviacionPorFase(bloque('relacion', '', [serie('Fase A', x(3.5)), serie('Fase B', x(3.5)), serie('Fase C', x(3.535))]));
    assert.equal(d.modo, 'teorica');
    assert.equal(+d.series[2].puntos[0].y.toFixed(3), 1);
  });
});

/* ─── Segunda revisión: lo que la primera corrección dejó mal ───── */

const fases = (nombres, a, b, c, x = '1') => nombres.map((n, i) => serie(n, { [x]: [a, b, c][i] }));

describe('la fase W es una fase, no vatios', () => {
  const nombres = [['1U', '1V', '1W'], ['1U-1N', '1V-1N', '1W-1N'], ['U-N', 'V-N', 'W-N'], ['MT - U', 'MT - V', 'MT - W'], ['MT U', 'MT V', 'MT W'],
    ['Fase 1U', 'Fase 1V', 'Fase 1W'], ['Fase A (U)', 'Fase B (V)', 'Fase C (W)'], ['2U-2N', '2V-2N', '2W-2N'], ['u-v', 'v-w', 'w-u'], ['U', 'V', 'W'], ['Fase U', 'Fase V', 'Fase W']];
  for (const n of nombres) {
    test(`resistencia ${n.join(' / ')}: 10 % de desbalance es rojo en las tres vías`, () => {
      lasTres('resistencia', [bloque('resistencia', 'mΩ', fases(n, 19, 19, 21), { titulo: 'Resistencia de devanados MT por TAP' })], ROJO,
        { inf: { resistencia: [{ devanado: 'MT', delta_max_pct: 10.17 }] } });
    });
  }
  test('excitación con «Fase C (W)»: 20 % entre externas se investiga', () => {
    lasTres('excitacion', [bloque('excitacion', 'mA', fases(['Fase A (U)', 'Fase B (V)', 'Fase C (W)'], 20, 14, 25))], NARANJA);
  });
  test('los vatios de verdad siguen fuera de la cuenta', () => {
    for (const w of [['W A', 'W B', 'W C'], ['Fase A (W)', 'Fase B (W)', 'Fase C (W)'], ['P (W) A', 'P (W) B', 'P (W) C'], ['Fase A W', 'Fase B W', 'Fase C W'], ['Pérdidas A', 'Pérdidas B', 'Pérdidas C']]) {
      const b = bloque('excitacion', 'mA', [...fases(['Fase A', 'Fase B', 'Fase C'], 20, 14, 20.4), ...fases(w, 150, 90, 260)]);
      lasTres('excitacion', [b], VERDE);
    }
  });
  test('un borne «1U» nunca se compara con el «2U» del otro devanado', () => {
    const b = bloque('resistencia', 'Ω', [...fases(['1U', '1V', '1W'], 2, 2, 2.01), ...fases(['2U', '2V', '2W'], 0.05, 0.05, 0.0501)]);
    lasTres('resistencia', [b], VERDE);
  });
});

describe('relación: la calculada y el %DIF se leen donde vengan', () => {
  const ABC = ['Fase A', 'Fase B', 'Fase C'];
  const tres = (y, extra) => ABC.map((n) => serie(n, { 1: extra ? { y, extra } : y }));
  const casos = {
    'serie aparte «Relación teórica»': bloque('relacion', '', [...tres(3.61), serie('Relación teórica', { 1: 3.5 })]),
    'series «%DIF Fase A/B/C»': bloque('relacion', '', [...tres(3.61), ...ABC.map((n) => serie(`%DIF ${n}`, { 1: 3.1 }))]),
    'toma nominal en el nombre': bloque('relacion', '', ABC.map((n) => serie(`${n} (TAP nominal)`, { 1: { y: 3.6, extra: { '%DIF': 2.86 } } }))),
    'barras «Relación medida (toma nominal)»': bloque('relacion', '', [serie('Relación medida (toma nominal)', Object.fromEntries(ABC.map((n) => [n, { y: 3.5, extra: { '%DIF': 1.2 } }])))]),
    'medida y teórica como dos series por fase': bloque('relacion', '', [serie('Relación medida', { 'Fase A': 3.61, 'Fase B': 3.61, 'Fase C': 3.61 }), serie('Relación teórica', { 'Fase A': 3.5, 'Fase B': 3.5, 'Fase C': 3.5 })]),
    'la tabla con «Relación teórica»': bloque('relacion', '', tres(3.61), { tabla: { columnas: ['TAP', 'Relación teórica', 'Fase A'], filas: [['1', 3.5, 3.61]] } }),
    'la tabla con «%DIF A»': bloque('relacion', '', tres(3.61), { tabla: { columnas: ['TAP', '%DIF A', '%DIF B', '%DIF C'], filas: [['1', 3.1, 3.1, 3.1]] } })
  };
  for (const [caso, b] of Object.entries(casos)) test(caso, () => lasTres('relacion', [b], ROJO));
  for (const k of ['Δ%', 'Δ (%)', 'ΔRelación (%)', '%Dev', 'Dev (%)', 'Variación (%)', '% Error', 'Desviación (%)']) {
    test(`extra «${k}» es la desviación`, () => lasTres('relacion', [bloque('relacion', '', tres(3.5, { [k]: 1.2 }))], ROJO));
  }
  for (const k of ['Relación (placa)', 'Nominal', 'Rel. teór.', 'Rel. nominal', 'Relación calculada', 'Relación teórica']) {
    test(`extra «${k}» es la relación calculada`, () => lasTres('relacion', [bloque('relacion', '', tres(3.6, { [k]: 3.5 }))], ROJO));
  }
  test('ni la tensión, ni el ángulo, ni el ensayo anterior son la desviación', () => {
    for (const k of ['Tensión nominal (V)', 'Variación de tensión (%)', 'Diferencia de fase (min)', '% Dif. anterior', 'Dif. vs promedio (%)']) {
      const b = bloque('relacion', '', tres(3.5, { 'Relación teórica': 3.5, [k]: 9 }));
      lasTres('relacion', [b], VERDE);
    }
  });
  test('una tabla con dos filas para la misma toma no se adivina', () => {
    const b = bloque('relacion', '', tres(3.61), { tabla: { columnas: ['TAP', 'Relación teórica'], filas: [['1', 3.5], ['1', 3.61]] } });
    assert.equal(detalle([b]).consolidado, VERDE);
    assert.equal(completarInforme({}, [b]).medido.relacion.desviacion ?? null, null);
  });
});

describe('la placa y los devanados', () => {
  test('voltios con espacio de miles', () => {
    assert.deepEqual(tensionesKv('110 000 / 34 500 / 13 800 V'), [110, 34.5, 13.8]);
    assert.deepEqual(tensionesKv('66 000 / 13 800 V'), [66, 13.8]);
    assert.deepEqual(tensionesKv('13 200 V / 480 V'), [13.2, 0.48]);
    assert.deepEqual(tensionesKv('34 500 - 480 V'), [34.5, 0.48]);
    lasTres('aislamiento', [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 0.3, 'MT-T': 0.4, 'BT-T': 0.4 })])], NARANJA, { kvs: tensionesKv('110 000 / 34 500 / 13 800 V') });
  });
  test('la regulación no es un devanado, se escriba como se escriba', () => {
    for (const t of ['34.5 +/- 2x2.5% / 13.8 kV', '34.5 ± 2x2.5% / 13.8 kV', '34.5±2x2.5%/13.8 kV']) assert.deepEqual(tensionesKv(t), [34.5, 13.8], t);
  });
  test('una unidad 13.8/0.48 kV rotulada MT–BT: el de 13.8 kV pide 5 GΩ', () => {
    const kvs = [13.8, 0.48];
    lasTres('aislamiento', [bloque('aislamiento', 'GΩ', [serie('1 min', { 'MT-T': 0.5, 'MT-BT': 8, 'BT-T': 0.6 })])], NARANJA, { kvs });
    const guardado = { aislamiento: [{ devanado: 'MT', asociado: 'Tierra', gohm: 0.5 }, { devanado: 'BT', asociado: 'Tierra', gohm: 0.6 }] };
    assert.equal(calificarPrueba('aislamiento', guardado, { kvs }).estado, NARANJA);
    assert.equal(sanitizarInforme({ ...guardado, identidad: { tensiones: '13.8/0.48 kV' } }).aislamiento.length, 2);
  });
});

describe('núcleo, reactancia y aceite', () => {
  test('un título que nombra devanados y núcleo no esconde los devanados', () => {
    for (const titulo of ['Resistencia de aislamiento del transformador y núcleo', 'Resistencia de aislamiento (transformador, núcleo) - Megger']) {
      const b = bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 3, 'BT-T': 18, 'Núcleo-T': 0.8 })], { titulo });
      lasTres('aislamiento', [b], NARANJA);
      assert.equal(tarjeta('nucleo', [b]).estado, VERDE, titulo);
    }
  });
  test('yugo, prensayugos y herraje se miden con el mínimo del núcleo', () => {
    for (const r of ['Yugo–Tierra', 'Prensayugos–T', 'Herraje–Tierra']) {
      const b = bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 20, 'BT-T': 18, [r]: 0.8 })]);
      lasTres('aislamiento', [b], VERDE);
      assert.equal(tarjeta('nucleo', [b]).estado, VERDE, r);
    }
  });
  test('«impedancia» y «%Z» son la reactancia de dispersión; la de secuencia cero no', () => {
    const y = { 'Fase A': 10.2, 'Fase B': 10.2, 'Fase C': 11.3 };
    for (const [prueba, titulo] of [['impedancia', ''], ['impedancia', 'Impedancia de cortocircuito'], ['%Z', ''], ['reactancia', '']]) {
      const b = bloque(prueba, '%', [serie('Medida', y)], { titulo: titulo || prueba });
      assert.equal(tarjeta('reactancia', [b]).estado, NARANJA, prueba + titulo);
      assert.equal(detalle([b]).consolidado, NARANJA, prueba + titulo);
    }
    assert.equal(familiaPrueba({ prueba: 'impedancia', titulo: 'Impedancia de secuencia cero', series: [] }), null);
  });
  test('reactancia: la placa puede venir en la tabla', () => {
    const b = bloque('reactancia', '%', [serie('Medida', { 'AT-BT': 11 })], { tabla: { columnas: ['Par', 'Z medida (%)', 'Z placa (%)'], filas: [['AT-BT', 11, 10]] } });
    assert.equal(tarjeta('reactancia', [b]).estado, NARANJA);
  });
  test('el factor de potencia del aceite no es el de los devanados', () => {
    const aceite = bloque('factor_potencia', '%', [serie('Aceite', { '25 °C': 0.05, '100 °C': 2.4 })], { titulo: 'Factor de potencia del aceite dieléctrico (ASTM D924)' });
    assert.equal(familiaPrueba(aceite), null);
    assert.equal(tarjeta('tand', [aceite, bloque('tand', '%', [serie('10 kV', { CH: 0.3, CHL: 0.31 })])]).estado, VERDE);
    assert.equal(familiaPrueba({ prueba: 'factor_potencia', titulo: 'Factor de potencia del aislamiento (devanados y aceite)', series: [] }), 'tand');
  });
});

describe('unidades y columnas que no son la medida', () => {
  const buje = (extra) => bloque('bushing', '%', [serie('Tan δ (%)', { H1: { y: 2.45, extra } })]);
  test('el factor de corrección no reemplaza al factor de potencia del buje', () => {
    for (const k of ['Factor de corrección', 'Corr Factor', 'F. corr.', 'Factor de temperatura']) {
      const b = buje({ 'Tan δ placa (%)': 0.8, [k]: 1, 'Cap. placa (pF)': 400, 'Cap. medida (pF)': 401 });
      lasTres('bushing', [b], ROJO);
    }
  });
  test('collar en vatios, esté la unidad donde esté', () => {
    const casos = [['vatios', 'Pérdidas', 'Collar'], ['Pérdidas (W)', 'Pérdidas', 'Collar'], ['', 'Pérdidas (W)', 'Collar'], ['', 'Pérdidas', 'Collar caliente - Pérdidas (W)'], ['mA / W', 'Pérdidas (W)', 'Collar']];
    for (const [unidad, nombre, titulo] of casos) lasTres('collar', [bloque('collar', unidad, [serie(nombre, { 'Collar 1': 0.25 })], { titulo })], NARANJA);
    lasTres('collar', [bloque('collar', 'milivatios', [serie('Pérdidas', { H1: 25 })])], VERDE);
    lasTres('collar', [bloque('collar', 'mW', [serie('Pérdidas', { H1: 100 })])], VERDE);
  });
  test('la corriente de fuga del collar no se califica', () => {
    assert.equal(tarjeta('collar', [bloque('collar', 'µA', [serie('Corriente', { H1: 150 })])]).estado, NEUTRAL);
  });
  test('«collar_bujes» con título de FP de bujes es la prueba de bujes', () => {
    const b = bloque('collar_bujes', '%', [serie('Tan δ (%)', { H1: { y: 2.45, extra: { 'Tan δ placa (%)': 0.35 } } })], { titulo: 'Factor de potencia de bujes (C1)' });
    lasTres('bushing', [b], ROJO);
    assert.equal(tarjeta('collar', [b]).estado, NEUTRAL);
  });
  test('temperatura, corriente, tensión y mínimo no son lecturas', () => {
    const r = (otra, v) => bloque('resistencia', 'Ω', [...['Fase A', 'Fase B', 'Fase C'].map((n) => serie(n, { 1: 1.4, 2: 1.38 })), serie(otra, { 1: v, 2: v })]);
    lasTres('resistencia', [r('Temperatura (°C)', 32)], VERDE);
    lasTres('resistencia', [r('Corriente de prueba (A)', 10)], VERDE);
    lasTres('tand', [bloque('tand', '%', [serie('Tan δ (%)', { CH: 0.3 }), serie('Tensión de ensayo (kV)', { CH: 10 })])], VERDE);
    lasTres('aislamiento', [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 20 }), serie('Valor mínimo', { 'AT-T': 1 })])], VERDE);
  });
  test('un bloque que ya viene en % no se vuelve a comparar entre fases', () => {
    lasTres('resistencia', [bloque('resistencia', '%', [serie('Desbalance', { 1: 0.4, 2: 6 })])], ROJO);
  });
});

describe('tan δ medido y corregido a 20 °C', () => {
  const dos = bloque('tand', '%', [serie('FP medido (%)', { CH: 0.62, CHL: 0.4 }), serie('FP corregido a 20 °C (%)', { CH: 0.45, CHL: 0.3 })]);
  const extra = bloque('tand', '%', [serie('FP medido (%)', { CH: { y: 0.62, extra: { 'FP corregido a 20 °C (%)': 0.45 } }, CHL: { y: 0.4, extra: { 'FP corregido a 20 °C (%)': 0.3 } } })]);
  const inf = { tand: [{ code: 'CH', valor_pct: 0.62 }, { code: 'CHL', valor_pct: 0.4 }] };
  test('manda el corregido en las tres vías, venga en serie o en «extra»', () => {
    for (const b of [dos, extra]) lasTres('tand', [b], VERDE, { inf });
  });
  test('una sección sin corregir sigue contando', () => {
    lasTres('tand', [bloque('tand', '%', [serie('10 kV', { CH: { y: 0.62, extra: { 'FP corregido a 20 °C (%)': 0.45 } }, CL: 0.7 })])], NARANJA);
    assert.equal(tarjeta('tand', [dos], { tand: [...inf.tand, { code: 'CT', valor_pct: 0.8 }] }).estado, NARANJA);
  });
  test('panel de tan δ: une todos los bloques y no mezcla capacitancias', () => {
    const at = bloque('tand', '%', [serie('10 kV', { CH: 0.32, CHL: 0.3 }), serie('Capacitancia (pF)', { CH: 9010 })], { titulo: 'AT' });
    const bt = bloque('tand', '%', [serie('10 kV', { CL: 1.35 })], { titulo: 'MT/BT' });
    const u = unirTand([at, bt]);
    assert.deepEqual(u.series.map((s) => [s.nombre, s.puntos.length]), [['10 kV', 3]]);
    const a = analizarTand([{ id: 'a', label: '2024', bloque: u }], ['CH', 'CHL', 'CL'], ['10 kV']);
    assert.deepEqual([a.M.length, a.peor.y, a.peor.sec], [3, 1.35, 'CL']);
    const c = unirTand([dos]);
    assert.deepEqual(c.series.map((s) => s.nombre), ['FP corregido a 20 °C (%)']);
    assert.ok(c.series[0].puntos.every((p) => p.a20));
    assert.equal(unirTand([bloque('tand', 'pF', [serie('Cap', { CH: 9010 })])]), null);
  });
  test('dos bloques con la misma tensión y la misma sección quedan separados', () => {
    const b = (titulo, y) => bloque('tand', '%', [serie('10 kV', { CH: y })], { titulo });
    assert.deepEqual(unirTand([b('Estrella', 0.3), b('Delta', 0.4)]).series.map((s) => s.nombre), ['10 kV', '10 kV · Delta']);
  });
  test('desde 230 kV IEEE baja a 0.4 %: el panel lo cuenta', () => {
    const rep = (kvAT) => [{ id: 'a', label: '2024', kvAT, bloque: bloque('tand', '%', [serie('10 kV', { CH: 0.45, CL: 0.3 })]) }];
    const cuenta = (kvAT) => analizarTand(rep(kvAT), ['CH', 'CL'], ['10 kV']);
    assert.deepEqual(cuenta(230).localizadas.map((l) => l.sec), ['CH']);
    assert.deepEqual(cuenta(110).localizadas, []);
  });
});

describe('«Valores por prueba» señala el número que reprobó', () => {
  test('relación: cumple contra la calculada pero no entre fases', () => {
    const b = bloque('relacion', '', [['Fase A', 0.3], ['Fase B', 0], ['Fase C', -0.3]].map(([n, d]) => serie(n, { 1: { y: +(3.5 * (1 + d / 100)).toFixed(5), extra: { '%DIF': d, 'Relación teórica': 3.5 } } })));
    const [f] = panel('relacion', [b]);
    assert.equal(f.ev.consolidado, ROJO);
    assert.ok(f.entreFases && Math.abs(f.desvMax - 0.6) < 0.01, String(f.desvMax));
    assert.equal(peorCasoFila('relacion', [f]).metrica, f.desvMax);
    assert.match(tarjeta('relacion', [b]).texto, /^0\.6\d*% entre fases$/);
  });
  test('aislamiento: el peor es el que falla SU mínimo, no el menor', () => {
    const kvs = [34.5, 0.48];
    const [f] = panel('aislamiento', [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 3, 'BT-T': 0.9, 'AT-BT': 12 })])], kvs);
    assert.deepEqual([f.metrica, f.ev.consolidado], [3, NARANJA]);
  });
  test('nivel de excitación: manda la placa del informe', () => {
    assert.equal(nivelDe('Corriente de excitación AT', 'estrella', [34.5, 13.8]).label, 'AT · 34.5 kV');
    assert.equal(nivelDe('Corriente de excitación AT', 'delta', [13.8, 0.48]).label, 'AT · 13.8 kV');
    assert.equal(nivelDe('AT por TAP - 10 kV', 'estrella', [63.5, 34.5, 13.8]).label, 'AT · 66 kV');
    assert.equal(nivelDe('AT por TAP - 10 kV', 'estrella', []).label, 'AT · 110 kV');
  });
});

describe('tendencia con la placa de la unidad', () => {
  const inf = (ano, filas) => ({ ano, aislamiento: filas.map(([devanado, gohm]) => ({ devanado, asociado: 'Tierra', gohm })) });
  test('la lectura y su mínimo son del mismo devanado', () => {
    const base = { minClase: 5, kvs: [34.5, 0.48] }, docs = [inf(2020, [['AT', 20], ['BT', 0.9]])];
    const m = analisisTendencia(docs, base).find((x) => x.key === 'aislamiento');
    assert.deepEqual([m.estado, m.vigente], [VERDE, 20]);
    const [b] = conCriterios({ bloques: bloquesTendencia(docs, base) }, base.kvs).bloques;
    assert.equal(medirBloque(b).mn.consolidado, VERDE);
  });
  test('a la IA le llega el mínimo de la unidad, no 5 GΩ para todas', () => {
    const base = { minClase: 0.1, kvs: [0.48, 0.208] };
    const [m] = resumenTendenciaParaIA([inf(2022, [['AT', 1.2]]), inf(2024, [['AT', 1.1]])], base);
    assert.deepEqual([m.limite, m.invertir], [0.1, true]);
  });
  test('tan δ: desde 230 kV se investiga a partir de 0.4 %', () => {
    const t = (ano, v) => ({ ano, tand: [{ code: 'CH', valor_pct: v }] });
    const guia = (kvs) => resumenTendenciaParaIA([t(2022, 0.3), t(2024, 0.35)], { kvs })[0].guia;
    assert.deepEqual([guia([230, 34.5]), guia([110, 34.5])], [0.4, 0.5]);
  });
  test('dos informes del mismo año no se pisan en la gráfica', () => {
    const t = (fecha, v) => ({ ano: 2021, fecha, tand: [{ code: 'CH', valor_pct: v }] });
    const [b] = bloquesTendencia([t('10/03/2021', 0.3), t('20/11/2021', 0.45), { ano: 2023, tand: [{ code: 'CH', valor_pct: 0.4 }] }]);
    const x = b.series[0].puntos.map((p) => String(p.x));
    assert.equal(new Set(x).size, 3);
    assert.equal(x[2], '2023');
  });
  test('reactancia: se compara el valor medido con el del ensayo anterior (IEEE p. 44)', () => {
    const r = (ano, v) => completarInforme({ ano }, [bloque('reactancia', '%', [serie('Medida', { 'AT-BT': { y: v, extra: { 'Placa (%)': 10 } } })])]);
    const m = (a, b) => analisisTendencia([r(2020, a), r(2024, b)], {}).find((x) => x.key === 'reactancia');
    // 9.8 → 10.2 %: contra la placa los dos están a 2 %; entre ellos cambió 4.08 %.
    const movio = m(9.8, 10.2);
    assert.deepEqual([movio.tendencia, movio.delta, movio.accion.etiqueta], ['empeora', 4.08, 'Predictiva']);
    assert.match(movio.proyeccion.texto, /significativo/);
    assert.equal(m(10.2, 10.1).tendencia, 'estable');
    assert.equal(m(10.25, 9.95).tendencia, 'empeora'); // bajar tampoco es mejorar
    assert.equal(resumenTendenciaParaIA([r(2020, 9.8), r(2024, 10.2)]).length, 0);
  });
});

describe('equipo nuevo', () => {
  const inf = (ano) => ({ ano, identidad: { ano_fabricacion: 2024, tensiones: '34.5/13.8 kV' } });
  const ais = [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 20 }), serie('IP', { 'AT-T': 1.05 })])];
  test('IEEE no usa el índice de polarización en equipos nuevos; NETA sí', () => {
    assert.equal(esEquipoNuevo(inf(2024)), true);
    assert.equal(esEquipoNuevo(inf(2025)), true);
    assert.equal(esEquipoNuevo(inf(2026)), false);
    assert.equal(esEquipoNuevo({ ano: 2024 }), false);
    assert.equal(tarjeta('aislamiento', ais, inf(2024)).estado, VERDE);
    assert.ok(tarjeta('aislamiento', ais, inf(2030)).estado.nivel > 0);
    const b = conCriterios({ bloques: ais }, [34.5, 13.8], { equipoNuevo: true }).bloques[0];
    assert.equal(medirBloque(b).mn.consolidado, VERDE);
  });
  test('núcleo: 300 MΩ se investiga en uno nuevo según las dos normas', () => {
    const n = [bloque('nucleo', 'MΩ', [serie('500 Vdc', { 'Núcleo-T': 300 })])];
    const ieee = (ano) => tarjeta('nucleo', n, inf(ano)).cuerpos.find((c) => c.id === 'IEEE').estado;
    assert.deepEqual([ieee(2024), ieee(2030)], [NARANJA, VERDE]);
  });
});

describe('lo que una persona corrige en «Editar datos» manda', () => {
  const form = (m = {}) => ({ tand: { CH: '1.35' }, excitacion_delta: '', relacion: [], resistencia: [], aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: '20' }, { devanado: 'Núcleo', asociado: 'Tierra', gohm: '0.8' }], collar_mw: '', drmOn: false, drm_min: '', drm_max: '', ...m });
  test('se marca solo la prueba que cambió', () => {
    assert.deepEqual(pruebasEditadas({}, form(), form()), []);
    assert.deepEqual(pruebasEditadas({}, form(), form({ tand: { CH: '0.35' } })), ['tand:CH']);
    assert.deepEqual(pruebasEditadas({ editados: ['collar'] }, form(), form({ aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: '12' }, form().aislamiento[1]] })), ['collar', 'aislamiento:AT']);
    assert.deepEqual(pruebasEditadas({}, form(), form({ aislamiento: [form().aislamiento[0], { devanado: 'Núcleo', asociado: 'Tierra', gohm: '0.6' }] })), ['nucleo']);
  });
  const ia = [bloque('tand', '%', [serie('10 kV', { CH: 1.35 })]), bloque('resistencia', 'Ω', fases(['Fase A', 'Fase B', 'Fase C'], 1, 1, 1.2), { titulo: 'Resistencia AT' })];
  test('el dato corregido reemplaza al que leyó la IA, y solo en esa prueba', () => {
    const inf = sanitizarInforme({ ano: 2024, tand: [{ code: 'CH', valor_pct: 0.35 }], editados: ['tand'], pdf: { estado: 'procesado' } });
    assert.deepEqual(inf.editados, ['tand']);
    assert.equal(tarjeta('tand', ia, inf).estado, VERDE);
    assert.equal(tarjeta('resistencia', ia, inf).estado, ROJO);
  });
  test('un informe corregido antes de existir la marca: manda el peor de los dos', () => {
    const viejo = { ano: 2024, tand: [{ code: 'CH', valor_pct: 0.7 }], pdf: { estado: 'procesado' } };
    assert.equal(tarjeta('tand', [bloque('tand', '%', [serie('10 kV', { CH: 0.3 })])], viejo).estado, NARANJA);
    assert.deepEqual(pruebasEditadas(viejo, form(), form({ collar_mw: '30' })), ['previo', 'collar']);
    const luego = { ...viejo, editados: ['previo', 'collar'], collar: { max_mw: 30 } };
    assert.equal(tarjeta('tand', [bloque('tand', '%', [serie('10 kV', { CH: 0.3 })])], luego).estado, NARANJA);
  });
  test('un informe sin correcciones no guarda la marca', () => assert.equal('editados' in sanitizarInforme({ ano: 2024 }), false));
});

/* ─── Tercera revisión independiente: una prueba por hallazgo ─── */

describe('lectura de rótulos del laboratorio', () => {
  const buje = (extra, y) => [bloque('bushing', '%', [serie('Tan δ medida (%)', { H2: { y, extra } })])];
  test('L1 · el ensayo anterior del buje no se toma como la medida de hoy', () => {
    const cap = { 'Tan δ placa (%)': 0.3, 'Cap. placa (pF)': 187, 'Cap. anterior (pF)': 187.4, 'Cap. medida (pF)': 200.1 };
    lasTres('bushing', buje(cap, 0.3), NARANJA); // +7 % contra la placa
    lasTres('bushing', buje({ 'Tan δ anterior (%)': 0.9, 'Tan δ placa (%)': 0.28, 'Cap. placa (pF)': 187, 'Cap. medida (pF)': 187.4 }, 0.3), VERDE);
  });
  test('L2 · «corrected to 20 °C» es el valor corregido, no el factor de corrección', () => {
    for (const cor of ['Power Factor Corrected to 20 °C (%)', 'Power factor corr. (%)', 'Dissipation factor corrected 20 °C (%)', 'Factor corregido (%)']) {
      const en = (m, c) => [bloque('tand', '%', [serie('Power Factor Measured (%)', { CH: m }), serie(cor, { CH: c })])];
      lasTres('tand', en(0.48, 0.55), NARANJA);
      lasTres('tand', en(0.62, 0.45), VERDE);
      lasTres('tand', [bloque('tand', '%', [serie('Power Factor Measured (%)', { CH: { y: 0.62, extra: { [cor]: 0.45 } } })])], VERDE);
    }
    // El factor de corrección sigue sin ser un factor de potencia.
    lasTres('tand', [bloque('tand', '%', [serie('Tan δ (%)', { CH: { y: 0.3, extra: { 'Factor de corrección': 0.9 } } })])], VERDE);
  });
  test('L3 · la relación calculada se reconoce con cualquiera de sus nombres', () => {
    for (const n of ['Relación de transformación nominal', 'Relación de transformación de placa', 'Calculated ratio', 'Relación de tensiones nominal', 'Relación según placa', 'Theoretical ratio', 'Calc. Ratio', 'Nameplate ratio', 'Relación teórica']) {
      const b = [bloque('relacion', '', ['A', 'B', 'C'].map((f) => serie('Fase ' + f, { 1: { y: 3.61, extra: { [n]: 3.5 } } })), { titulo: 'Relación AT/MT' })];
      const t = tarjeta('relacion', b);
      assert.deepEqual([t.estado, /3\.14/.test(t.texto)], [ROJO, true], n);
    }
  });
  // La reactancia no va en «Valores por prueba»: tarjeta y detalle.
  const lasDos = (b, estado) => { assert.equal(tarjeta('reactancia', b).estado, estado, 'tarjeta'); assert.equal(detalle(b).consolidado, estado, 'detalle'); };
  test('L4 · «a 75 °C» no es la fase C ni «toma nominal» la placa', () => {
    for (const [n, x] of [['Impedancia a 75 °C (%)', 'AT-BT'], ['Impedancia medida (toma nominal)', 'AT-BT'], ['Uk a 75 °C (%)', 'AT-BT'], ['Z medida @ TAP nominal', 'AT-BT'], ['Impedancia medida (%)', 'AT-BT 75 °C'], ['Impedancia medida (%)', 'AT-BT']]) {
      lasDos([bloque('reactancia', '%', [serie(n, { [x]: { y: 11, extra: { 'Placa (%)': 10 } } })])], NARANJA);
    }
  });
  test('L5 · series que no son fases no se comparan entre sí', () => {
    const con = (y, placa) => ({ 'AT-BT': placa ? { y, extra: { 'Placa (%)': placa } } : y });
    lasDos([bloque('reactancia', '%', [serie('Z (%)', con(10.05, 10)), serie('X (%)', con(10.03)), serie('R (%)', con(0.42))])], VERDE);
    lasDos([bloque('reactancia', '%', [serie('TAP 1', con(10.9, 10.85)), serie('TAP 9', con(10.2, 10.15)), serie('TAP 17', con(9.8, 9.78))])], VERDE);
    const r = ['A', 'B', 'C'].map((f, i) => bloque('resistencia', 'mΩ', [serie('R medida', { 1: 100 + i * 0.1 }), serie('R corregida a 75 °C', { 1: 116 + i * 0.1 })], { titulo: `Resistencia AT fase ${f}` }));
    const t = tarjeta('resistencia', r, { resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }] });
    assert.equal(t.estado, VERDE);
  });
  test('L6 · manda el valor corregido a 20 °C, también entre bloques y en el aislamiento', () => {
    const kv10 = serie('Tan δ @ 10 kV', { CH: { y: 0.62, extra: { 'Tan δ corregida a 20 °C (%)': 0.45 } } }), kv2 = serie('Tan δ @ 2 kV', { CH: 0.61 });
    lasTres('tand', [bloque('tand', '%', [kv10, kv2])], VERDE);
    lasTres('tand', [bloque('tand', '%', [kv10]), bloque('tand', '%', [kv2])], VERDE);
    // La lectura sin corregir se dibuja marcada y no entra al análisis.
    const u = unirTand([bloque('tand', '%', [kv10, kv2])]);
    assert.deepEqual(u.series.map((s) => [s.nombre, s.puntos[0].y, !!s.puntos[0].sinCorregir]), [['Tan δ @ 10 kV', 0.45, false], ['Tan δ @ 2 kV', 0.61, true]]);
    const a = analizarTand([{ label: '2024', ord: 1, bloque: u, kvAT: 110 }], ['CH'], u.series.map((s) => s.nombre));
    assert.deepEqual(a.M.map((m) => m.y), [0.45]);
    const ais = (y, corregido, un = 'GΩ') => [bloque('aislamiento', 'GΩ', [serie('Aislamiento (GΩ)', { 'AT-T': { y, extra: { [`Corregido a 20 °C (${un})`]: corregido } } })])];
    const fila = (gohm, mas) => ({ inf: { aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm }], ...mas } });
    lasTres('aislamiento', ais(6, 3), NARANJA, fila(6));
    lasTres('aislamiento', ais(3.2, 11.2), VERDE, fila(3.2)); // la fila guardada en caliente cede
    lasTres('aislamiento', ais(3.2, 11200, 'MΩ'), VERDE, fila(3.2));
    assert.match(JSON.stringify(tarjeta('aislamiento', ais(6, 3), fila(6).inf).cuerpos), /corregida a 20 °C por el informe/);
    // Si una persona corrigió la fila, manda la suya.
    assert.equal(tarjeta('aislamiento', ais(3.2, 11.2), fila(4, { editados: ['aislamiento:AT'] }).inf).estado, NARANJA);
    assert.deepEqual(soloAislamiento(ais(3.2, 11.2)[0]).series[0].puntos.map((p) => p.y), [11.2]);
  });
  test('rótulos en inglés que se confundían', () => {
    assert.deepEqual(tensionesKv('H1: 110 kV / X1: 13.8 kV'), [110, 13.8]);
    assert.equal(familiaPrueba({ prueba: 'insulation_resistance', series: [] }), 'aislamiento');
    lasTres('collar', [bloque('collar', 'mWatts', [serie('Pérdidas', { X1: 45 })])], VERDE);
  });
});

describe('lo que dice cada norma', () => {
  const PLACA = { 'Placa (%)': 10.2 };
  const porFase = (a, b, c, extra) => [bloque('reactancia', '%', ['A', 'B', 'C'].map((f, i) => serie('Fase ' + f, { 'AT-BT': extra ? { y: [a, b, c][i], extra } : [a, b, c][i] })))];
  const tendencia = (key, ...infs) => analisisTendencia(infs, { kvs: [110, 13.8] }).find((m) => m.key === key);
  test('N1 · la reactancia se compara fase por fase, no por el promedio', () => {
    const m = tendencia('reactancia', completarInforme({ ano: 2021 }, porFase(10.15, 10.10, 10.17, PLACA)), completarInforme({ ano: 2024 }, porFase(10.15, 10.53, 10.17, PLACA)));
    assert.equal(m.delta, 4.26);
    assert.match(m.proyeccion.texto, /fase B.*significativo/);
    assert.equal(m.relevante, true);
  });
  test('N2 · el cambio entre ensayos no necesita la placa', () => {
    const eq = (ano, y, placa) => completarInforme({ ano }, [bloque('reactancia', '%', [serie('Impedancia', { 'AT-BT': placa ? { y, extra: { 'Placa (%)': placa } } : y })])]);
    const caso = (a, b) => { const m = tendencia('reactancia', a, b); return [m.delta, m.tendencia, m.accion.etiqueta]; };
    assert.deepEqual(caso(eq(2021, 5), eq(2024, 5.4)), [8, 'empeora', 'Predictiva']);
    assert.deepEqual(caso(eq(2021, 5.1, 5.2), eq(2024, 5.5)), [7.84, 'empeora', 'Predictiva']);
  });
  test('N3 · el año de la ficha dice que es nuevo si el informe no trae su placa', () => {
    const inf = completarInforme({ ano: 2024, identidad: { tensiones: '110/13.8 kV' } }, [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 22, 'BT-T': 18 }), serie('IP', { 'AT-T': 1.08, 'BT-T': 1.3 })])]);
    const con = (anoUnidad) => calificarPrueba('aislamiento', inf, { minNeta: 5, kvs: [110, 13.8], anoUnidad });
    assert.equal(con(2024).estado, VERDE);
    assert.match(JSON.stringify(con(2024).cuerpos), /equipo nuevo: IEEE no usa este índice/);
    assert.ok(con(1998).estado.nivel > 0);
  });
  test('N4 · repetir la medición es costumbre del tablero: la página 44 de IEEE no lo pide', () => {
    const m = tendencia('reactancia', completarInforme({ ano: 2021 }, porFase(10.05, 10.05, 10.05, PLACA)), completarInforme({ ano: 2024 }, porFase(10.29, 10.29, 10.29, PLACA)));
    assert.match(m.proyeccion.texto, /en la práctica conviene repetir/);
  });
  test('N5 y T4 · una medida que cumple y sube no dice que pasó un límite', () => {
    const collar = (ano, mw) => ({ ano, collar: { max_mw: mw } });
    const m = tendencia('collar', collar(2021, 38), collar(2024, 45));
    assert.equal(m.estado, VERDE);
    assert.match(m.accion.texto, /Sigue dentro de norma, pero desmejoró/);
    assert.doesNotMatch(m.accion.texto, /> ?100|supera/i);
    for (const f of ['collar', 'bushing', 'tand', 'excitacion', 'resistencia', 'relacion']) {
      assert.match(accionPrueba(f, { estado: VERDE, tendencia: 'empeora', delta: 18 }).texto, /Sigue dentro de norma/, f);
    }
    const solo = tendencia('tand', { ano: 2024, tand: [{ code: 'CH', valor_pct: 0.3 }] });
    assert.match(solo.proyeccion.texto, /Un solo informe/);
  });
  test('N6 y T3 · desde 230 kV el límite escrito es el 0.4 % con el que se califica', () => {
    const b = [bloque('tand', '%', [serie('10 kV', { CH: 0.45, CHL: 0.31, CL: 0.33 })])];
    lasTres('tand', b, NARANJA, { kvs: [230, 34.5] });
    lasTres('tand', b, VERDE, { kvs: [110, 34.5] });
    assert.match(JSON.stringify(tarjeta('tand', b, {}, [230, 34.5]).cuerpos.find((c) => c.id === 'IEEE')), /0\.4\s?%/);
  });
  test('T2 · IEEE no acepta los GΩ: aprobó el índice de polarización, que es otra magnitud', () => {
    const b = [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 2, 'MT-T': 3, 'AT-MT': 4 }), serie('IP', { 'AT-T': 2.1, 'MT-T': 2.2, 'AT-MT': 2.3 })])];
    const mn = detalle(b, 0, [34.5, 13.8]);
    assert.deepEqual([mn.consolidado, mn.divergen], [NARANJA, false]);
  });
  test('T3 · sin la relación calculada no se dice que cumple contra ella', () => {
    const b = [bloque('relacion', '', fases(['Fase A', 'Fase B', 'Fase C'], 4.683, 4.683, 4.683), { titulo: 'Relación AT/BT' })];
    const m = tendencia('relacion', completarInforme({ ano: 2024 }, b));
    assert.equal(m.accion.etiqueta, 'Diagnóstica');
    assert.match(m.recomendacion, /coinciden entre sí.*falta la relación calculada/);
    assert.doesNotMatch(m.recomendacion, /cumple ±/i);
  });
});

describe('F4 · la corrección manda en su fila y no tapa las demás', () => {
  const editado = (mas) => ({ pdf: { estado: 'procesado' }, ...mas });
  const tomas = (dev, filas) => bloque('resistencia', 'mΩ', ['A', 'B', 'C'].map((f, k) => serie('Fase ' + f, Object.fromEntries(filas.map((r, i) => [i + 1, r[k]])))), { titulo: `Resistencia de devanados ${dev}` });
  const MT = tomas('MT', [[40, 40.1, 40.2], [39, 39.1, 39.2], [38, 38.1, 40.7]]);
  test('resistencia: corregir AT deja ver la toma mala de MT', () => {
    for (const at of ['AT', 'HV', 'Alta tensión']) {
      const t = tarjeta('resistencia', [tomas(at, [[1000, 1003, 1060]]), MT], editado({ resistencia: [{ devanado: 'AT', delta_max_pct: 0.6 }], editados: ['resistencia:AT'] }));
      assert.deepEqual([t.estado, t.texto], [ROJO, '6.935%'], at);
    }
    // Una lectura que no dice de qué devanado es podría ser justo la corregida.
    assert.equal(tarjeta('resistencia', [bloque('resistencia', 'mΩ', fases(['Fase A', 'Fase B', 'Fase C'], 1, 1, 1.06))], editado({ resistencia: [{ devanado: 'AT', delta_max_pct: 0.6 }], editados: ['resistencia:AT'] })).estado, VERDE);
  });
  test('relación: corregir AT/MT deja ver la toma mala de AT/BT', () => {
    const rel = (par, teo, v) => bloque('relacion', '', ['A', 'B', 'C'].map((f, k) => serie('Fase ' + f, { 1: { y: v[k], extra: { 'Relación teórica': teo } } })), { titulo: `Relación de transformación ${par}` });
    const inf = editado({ relacion: [{ devanado: 'AT', asociado: 'MT', desviacion_pct: 0.06 }], editados: ['relacion:AT/MT'] });
    const mal = rel('MT/AT', 3.171, [3.19, 3.19, 3.19]);
    assert.equal(tarjeta('relacion', [mal], inf).estado, VERDE);
    const t = tarjeta('relacion', [mal, rel('AT/BT', 7.97, [8.08, 8.081, 8.08])], inf);
    assert.deepEqual([t.estado, /1\.39/.test(t.texto)], [ROJO, true]);
  });
  test('aislamiento y tan δ: lo que nadie tocó se sigue calificando', () => {
    const a = tarjeta('aislamiento', [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 2, 'BT-T': 0.4 })])], editado({ aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: 20 }], editados: ['aislamiento:AT'] }));
    assert.deepEqual([a.estado, a.texto], [NARANJA, '0.4GΩ']);
    const t = tarjeta('tand', [bloque('tand', '%', [serie('10 kV', { CH: 3.2, CHL: 0.3, CL: 1.6 })])], editado({ tand: [{ code: 'CH', valor_pct: 0.32 }], editados: ['tand:CH'] }));
    assert.deepEqual([t.estado, t.texto], [ROJO, '1.6%']);
  });
  test('en 34.5/0.48 kV «MT» y «BT» son el mismo devanado; en 13.8/0.48 rotulado MT–BT, dos', () => {
    const b = [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 20, 'X-T': 0.05 })])];
    const inf = editado({ aislamiento: [{ devanado: 'BT', asociado: 'Tierra', gohm: 5 }], editados: ['aislamiento:BT'] });
    assert.equal(tarjeta('aislamiento', b, inf, [34.5, 0.48]).estado, VERDE);
    const dos = [bloque('aislamiento', 'GΩ', [serie('1 min', { 'MT-T': 0.6, 'BT-T': 0.05 })])];
    assert.equal(tarjeta('aislamiento', dos, inf, [13.8, 0.48]).texto, '0.6GΩ');
  });
  test('el núcleo no se quita al corregir el aislamiento, ni al revés', () => {
    const b = [bloque('aislamiento', 'GΩ', [serie('1 min', { 'AT-T': 2, 'Núcleo-T': 0.006 })])];
    const inf = editado({ aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: 20 }], editados: ['aislamiento:AT'] });
    assert.equal(tarjeta('aislamiento', b, inf).estado, VERDE);
    assert.ok(tarjeta('nucleo', b, inf).estado.nivel > 0);
  });
  test('la marca no depende del orden, y «verificar» no es corregir el valor', () => {
    assert.deepEqual(['MT-AT', 'AT/MT', 'BT–AT', ''].map(claveFila), ['AT/MT', 'AT/MT', 'AT/BT', '']);
    assert.deepEqual([filasCorregidas({ editados: ['tand:CH', 'collar'] }, 'tand'), filasCorregidas({ editados: ['collar'] }, 'collar'), filasCorregidas({}, 'tand')], [['CH'], [''], []]);
    const m = (mas) => ({ tand: { CH: '', CL: '1.6' }, excitacion_delta: '', relacion: [], resistencia: [{ devanado: 'AT', delta_max_pct: '6', verificar: false, no_medido: false, ...mas }], aislamiento: [], collar_mw: '', drmOn: false, drm_min: '', drm_max: '' });
    assert.deepEqual(pruebasEditadas({}, m(), m({ verificar: true })), []);
    assert.deepEqual(pruebasEditadas({}, m(), m({ delta_max_pct: '0.6' })), ['resistencia:AT']);
    assert.deepEqual(pruebasEditadas({}, m(), m({ delta_max_pct: '' })), ['resistencia:AT']); // borrar también es corregir
  });
  test('un informe viejo deja de estar en duda cuando la persona confirma lo escrito', () => {
    const viejo = { ano: 2024, tand: [{ code: 'CH', valor_pct: 0.3 }], pdf: { estado: 'procesado' } };
    const m = { tand: { CH: '0.3' }, excitacion_delta: '', relacion: [], resistencia: [], aislamiento: [], collar_mw: '', drmOn: false, drm_min: '', drm_max: '' };
    const ia = [bloque('tand', '%', [serie('10 kV', { CH: 1.35 })])];
    assert.equal(tarjeta('tand', ia, viejo).estado, ROJO);
    const editados = pruebasEditadas(viejo, m, m, { confirmar: true });
    assert.deepEqual(editados, ['tand']);
    // Lo que quedó en blanco también es una respuesta, si se sabe que el PDF lo traía.
    assert.deepEqual(pruebasEditadas({ ...viejo, medido: { tand: { valor: 1.35 }, resistencia: { porDevanado: { AT: 7 } } } }, m, m, { confirmar: true }), ['tand', 'resistencia']);
    assert.equal(tarjeta('tand', ia, { ...viejo, editados }).estado, VERDE);
  });
});

describe('F6 · lo que lee el lector local no se pierde ni se da por bueno', () => {
  const lee = (t) => sanitizarInforme({ ano: 2024, ...medicionesDelLector(extraerMediciones(t)) });
  test('las cuatro pruebas quedan «por verificar», nunca «No realizada» ni verdes', () => {
    const inf = lee('Tangente delta: CH 0.32 % CHL 0.30 % CL 0.35 %. Relación de transformación: error máximo 1.40 %. Resistencia de devanados: desbalance máximo 6.90 %. Resistencia de aislamiento AT-Tierra 0.80 GΩ. Collar caliente: H1 310 mW');
    assert.deepEqual(inf.sin_confirmar, { relacion: 1.4, resistencia: 6.9, aislamiento: 0.8, collar: 310 });
    for (const [k, v] of [['relacion', '1.4%'], ['resistencia', '6.9%'], ['aislamiento', '0.8 GΩ'], ['collar', '310 mW']]) {
      const t = calificarPrueba(k, inf, { minNeta: 5, kvs: [110, 13.8] });
      assert.equal(t.estado, AMBAR, k);
      assert.ok(t.texto.includes(v) && /sin IA/.test(t.texto), t.texto);
    }
    assert.notEqual(estadoInforme(inf, { minNeta: 5, kvs: [110, 13.8] }), VERDE);
  });
  test('el límite escrito en el informe no es la medida', () => {
    const inf = lee('Relación de transformación. Desviación máxima permitida 0.5 % según IEEE. Medido 0.08 %. Resistencia de devanados: desbalance máximo permitido 2 %. Medido 0.4 %.');
    assert.deepEqual(inf.sin_confirmar, { relacion: 0.08, resistencia: 0.4 });
  });
  test('escrita en su fila, se califica como cualquier otra', () => {
    const inf = sanitizarInforme({ ano: 2024, sin_confirmar: { collar: 310 }, resistencia: [{ devanado: 'AT', delta_max_pct: 6.9 }] });
    assert.equal(calificarPrueba('resistencia', inf, {}).estado, ROJO);
    assert.equal('sin_confirmar' in sanitizarInforme({ ano: 2024 }), false);
  });
});
