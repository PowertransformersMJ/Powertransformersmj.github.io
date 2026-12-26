// Casos del último repaso independiente (99 §285): rótulos que los informes traen de otra
// manera, correcciones a mano que no deben tapar otra fila, y el lector local sin IA.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { completarInforme, unirTand, medirBloque } from '../assets/js/domain/pruebas_electricas_medicion.js';
import { esIP, tensionesKv } from '../assets/js/domain/pruebas_electricas_rotulos.js';
import { pruebasEditadas, marcaNucleo, leidoSinConfirmar } from '../assets/js/domain/pruebas_electricas_multinorma.js';
import { conCriterios } from '../assets/js/domain/pruebas_electricas_criterios.js';
import { informeVigente } from '../assets/js/domain/pruebas_electricas_bloques.js';
import { analisisTendencia, anotarCambios } from '../assets/js/domain/pruebas_electricas_tendencia.js';
import { ESTADOS } from '../assets/js/domain/pruebas_electricas_semaforo.js';
import { minNetaGohm } from '../assets/js/domain/pruebas_electricas_schema.js';
import { extraerMediciones, medicionesDelLector } from '../assets/js/domain/pruebas_electricas_extraccion.js';
import { calificarPrueba, estadoVigente } from '../assets/js/ui/pruebas/semaforo.js';
import { filaDe, gruposDe } from '../assets/js/ui/pruebas/tablas-pruebas-panel.js';

const { VERDE, AMBAR, NARANJA, ROJO } = ESTADOS;
const pts = (o) => Object.entries(o).map(([x, y]) => (y && typeof y === 'object' ? { x, ...y } : { x, y }));
const serie = (nombre, o) => ({ nombre, puntos: pts(o) });
const bloque = (prueba, titulo, unidad, ...series) => ({ prueba, titulo, unidad, series });
const TRES = [110, 34.5, 13.8], DOS = [110, 13.8];
const tarjeta = (key, bloques, inf = {}, kvs = TRES) => calificarPrueba(key, completarInforme({ ano: 2024, ...inf }, bloques, kvs), { minNeta: minNetaGohm(kvs[0]), kvs });
const da = (key, bloques, estado, inf, kvs, m) => assert.equal(tarjeta(key, bloques, inf, kvs).estado, estado, m);

describe('tan δ: el valor de otro ensayo no corrige al de hoy', () => {
  const hoy = bloque('tand', 'Factor de potencia por sección', '%', serie('Tan δ @ 10 kV', { CH: 1.3, CHL: 0.25, CL: 0.3 }));
  const guardado = { tand: [{ code: 'CH', valor_pct: 1.3 }] };
  test('fábrica, ensayo anterior o un año viejo, aunque digan «a 20 °C»', () => {
    for (const [titulo, nombre] of [['Factor de potencia – protocolo de fábrica', 'Tan δ a 20 °C (%)'], ['Tan δ', 'Fábrica (corregido a 20 °C)'],
      ['Comparación con ensayo anterior 2019', 'FP corregido 20 °C (%)'], ['Histórico', 'FP 2019 a 20 °C (%)'], ['Tan δ', 'FP 2019 a 20 °C (%)']]) {
      const b = bloque('tand', titulo, '%', serie(nombre, { CH: 0.3, CHL: 0.25, CL: 0.3 }));
      da('tand', [hoy, b], ROJO, guardado, TRES, `${titulo} / ${nombre}`);
      assert.ok(unirTand([hoy, b], 2024).series.some((s) => s.nombre === 'Tan δ @ 10 kV' && s.puntos.some((p) => p.y === 1.3)), 'la lectura de hoy se dibuja');
      const enUno = { ...hoy, series: [...hoy.series, ...b.series] };
      if (!/anterior|Hist/.test(titulo) && !/protocolo/.test(titulo)) da('tand', [enUno], ROJO, guardado, TRES, 'en el mismo bloque: ' + nombre);
    }
  });
  test('la corrección de hoy sí manda, aunque cite una norma con su año', () => {
    for (const nombre of ['FP corregido a 20 °C', 'FP a 20 °C (IEEE C57.152-2013)', 'FP 2024 a 20 °C', 'FP corregido (curva del fabricante)']) {
      da('tand', [hoy, bloque('tand', 'Tan δ corregida', '%', serie(nombre, { CH: 0.4, CHL: 0.2, CL: 0.3 }))], VERDE, guardado, TRES, nombre);
    }
  });
});

describe('rótulos', () => {
  test('el índice de polarización se reconoce en plural y pegado', () => {
    for (const r of ['Índices de polarización', 'Índice de polarización', 'indicePolarizacion', 'IP', 'P.I.']) assert.ok(esIP(r), r);
    for (const r of ['Corriente de polarización', 'Inductancia de polarización', 'Descripción']) assert.ok(!esIP(r), r);
    const gohm = bloque('aislamiento', 'Resistencia de aislamiento', 'GΩ', serie('1 min', { 'AT–T': 20, 'BT–T': 18 }));
    const t = tarjeta('aislamiento', [gohm, bloque('aislamiento', 'Índices de polarización (R10 min / R1 min)', '', serie('Valor', { 'AT–T': 0.85, 'BT–T': 1.6 }))], {}, DOS);
    assert.deepEqual([t.estado, /IP 0\.85/.test(t.texto)], [ROJO, true]);
  });
  test('los bornes de la placa no son tensiones', () => {
    for (const p of ['H1-H3 110 kV / X1-X0 13.8 kV', 'H1-H2-H3: 110 kV / X0-X1-X2-X3: 13.8 kV', 'H1, H2, H3: 110 kV / X1, X2, X3: 13.8 kV', 'H1: 110 kV / X1: 13.8 kV', '1U-1V-1W 110 kV / 2U-2V-2W 13.8 kV', '110/13.8 kV']) assert.deepEqual(tensionesKv(p), DOS, p);
    assert.deepEqual(tensionesKv('H1-H0: 110 kV'), [110]);
  });
});

describe('corregir una fila: quita esa lectura y ninguna otra', () => {
  const fases = (dev, ...v) => ['A', 'B', 'C'].map((f, i) => serie(`${dev}Fase ${f}`, v[i]));
  const mal = (x) => [{ [x]: 19.28 }, { [x]: 19.3 }, { [x]: 21.9 }];
  test('la lectura corregida no vuelve aunque el bloque la llame por su tensión o su borne', () => {
    const inf = { resistencia: [{ devanado: 'BT', delta_max_pct: 0.3 }], editados: ['resistencia:BT'] };
    for (const x of ['13.8 kV', 'Y', 'BT', 'Y1-Y0']) da('resistencia', [bloque('resistencia', 'Resistencia de devanados MT y BT (R medida)', 'mΩ', ...fases('', ...mal(x)))], VERDE, inf, TRES, x);
    da('resistencia', [bloque('resistencia', 'Resistencia de devanados BT', 'mΩ', ...fases('', ...mal('X1-X0')))], VERDE, { ...inf, resistencia: [{ devanado: 'AT', delta_max_pct: 0.2 }, ...inf.resistencia] }, []);
    const ais = { aislamiento: [{ devanado: 'AT', asociado: 'Tierra', gohm: 35 }], editados: ['aislamiento:AT'] };
    for (const x of ['AT vs BT+Tierra', 'AT contra BT y tierra', 'AT–(BT+T)', 'AT–T']) da('aislamiento', [bloque('aislamiento', 'Resistencia de aislamiento', 'GΩ', serie('1 min', { [x]: 0.35 }))], VERDE, ais, DOS, x);
  });
  test('una fila guardada como «MT y BT» cubre los dos devanados', () => {
    da('resistencia', [bloque('resistencia', 'Resistencia de devanados MT y BT', 'mΩ', ...fases('BT - ', ...mal('BT')))], VERDE,
      { resistencia: [{ devanado: 'MT y BT', delta_max_pct: 0.3 }], editados: ['resistencia:MT/BT'] });
  });
  test('con tres devanados, corregir MT no tapa la falla de BT', () => {
    const inf = { resistencia: [{ devanado: 'AT', delta_max_pct: 0.2 }, { devanado: 'MT', delta_max_pct: 0.4 }], editados: ['resistencia:MT'] };
    const b = bloque('resistencia', 'Resistencia de devanados MT y BT', 'mΩ', ...fases('MT - ', { 'MT-A': 161 }, { 'MT-B': 161 }, { 'MT-C': 190 }), ...fases('BT - ', { 'BT-A': 19.28 }, { 'BT-B': 19.3 }, { 'BT-C': 21 }));
    for (const tensiones of ['110/34.5/13.8 kV', '110/34.5-13.8 kV', '110/34.5 kV']) da('resistencia', [b], ROJO, { ...inf, identidad: { tensiones } }, TRES, tensiones);
    const ais = bloque('aislamiento', 'Aislamiento', 'GΩ', serie('1 min', { 'AT–T': 20, 'MT–T': 0.12, 'BT–T': 0.8 }));
    da('aislamiento', [ais], NARANJA, { identidad: { tensiones: '110/34.5-13.8 kV' }, aislamiento: [{ devanado: 'MT', asociado: 'Tierra', gohm: 12 }], editados: ['aislamiento:MT'] });
  });
  test('en dos devanados «X», «MT» y «BT» siguen siendo el mismo', () => {
    da('resistencia', [bloque('resistencia', 'Resistencia de devanados', 'mΩ', ...fases('AT - ', { 1: 100 }, { 1: 100.1 }, { 1: 100.2 }), ...fases('X - ', ...mal('X1-X0')))], VERDE,
      { resistencia: [{ devanado: 'BT', delta_max_pct: 0.3 }], editados: ['resistencia:BT'] }, [34.5, 0.48]);
  });
  test('corregir AT/MT no quita la relación AT/BT aunque las series se llamen por el borne', () => {
    const r = (titulo, dif, n) => bloque('relacion', titulo, '', ...n.map((nombre) => serie(nombre, { 3: { y: 8.08, extra: { '%DIF': dif } } })));
    const inf = { relacion: [{ devanado: 'AT', asociado: 'MT', desviacion_pct: 0.06 }, { devanado: 'AT', asociado: 'BT' }], editados: ['relacion:AT/MT'] };
    for (const [a, b] of [['Relación de transformación AT/MT', 'Relación de transformación AT/BT'], ['Relación 110/34.5 kV', 'Relación 110/13.8 kV'], ['Relación H-X', 'Relación H-Y']]) {
      for (const n of [['Fase A (H1-H3)', 'Fase B (H2-H1)', 'Fase C (H3-H2)'], ['AT - Fase A', 'AT - Fase B', 'AT - Fase C'], ['Fase A', 'Fase B', 'Fase C']]) {
        da('relacion', [r(a, 2.5, n), r(b, 1.4, n)], ROJO, inf, TRES, `${b} · ${n[0]}`);
        da('relacion', [r(a, 2.5, n), r(b, 0.1, n)], VERDE, inf, TRES, `${b} · ${n[0]} sana`);
      }
    }
  });
  test('tan δ de tres devanados: corregir CL no tapa CT, se escriba como se escriba', () => {
    const inf = { tand: [{ code: 'CH', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.32 }, { code: 'CT', valor_pct: 0.45 }], editados: ['tand:CL'] };
    for (const [h, l, t] of [['CH', 'CL', 'CT'], ['AT–T', 'MT–T', 'BT–T'], ['AT-Tierra (CH)', 'MT-Tierra (CL)', 'BT-Tierra (CT)'], ['ICH', 'ICL', 'ICT']]) {
      const b = bloque('tand', 'Factor de potencia', '%', serie('FP medido', { [h]: 0.31, [l]: 3.2, [t]: 0.45 }), serie('FP corregido a 20 °C', { [h]: 0.3, [l]: 3.1, [t]: 0.56 }));
      da('tand', [b], NARANJA, inf, TRES, t);
    }
  });
  test('núcleo, herrajes y yugo son lecturas distintas', () => {
    assert.deepEqual(['Núcleo–Tierra', 'Core-Gnd', 'Herrajes–Tierra', 'Yugo–Tierra', 'Núcleo–Herrajes', ''].map(marcaNucleo), ['nucleo', 'nucleo', 'nucleo:herrajes', 'nucleo:yugo', 'nucleo:núcleo–herrajes', 'nucleo']);
    const b = bloque('aislamiento', 'Aislamiento del núcleo a 500 V CC', 'MΩ', serie('1 min', { 'Núcleo-Tierra': 65, 'Herrajes-Tierra': 4 }));
    const inf = { aislamiento: [{ devanado: 'Núcleo', asociado: 'Tierra', gohm: 0.65 }], editados: ['nucleo'] };
    da('nucleo', [b], NARANJA, inf);
    da('nucleo', [{ ...b, series: [serie('1 min', { 'Núcleo-Tierra': 65 })] }], VERDE, inf);
    da('nucleo', [b], VERDE, { aislamiento: [...inf.aislamiento, { devanado: 'Herrajes', asociado: 'Tierra', gohm: 0.7 }], editados: ['nucleo', 'nucleo:herrajes'] });
  });
});

describe('qué marca «Editar datos»', () => {
  const m = (mas) => ({ tand: {}, excitacion_delta: '', relacion: [], resistencia: [], aislamiento: [], collar_mw: '', drmOn: false, drm_min: '', drm_max: '', ...mas });
  const ais = (devanado, asociado, gohm) => m({ aislamiento: [{ devanado, asociado, gohm }] });
  const rel = (devanado, asociado, desviacion_pct) => m({ relacion: [{ i: 0, devanado, asociado, desviacion_pct }] });
  test('«P – Tierra» es el devanado de alta, no todo el aislamiento', () => {
    assert.deepEqual(pruebasEditadas({}, m(), ais('P', 'Tierra', '35')), ['aislamiento:AT']);
    assert.deepEqual(pruebasEditadas({}, m(), ais('T', 'T', '35')), ['aislamiento:BT']);
    assert.deepEqual(pruebasEditadas({}, m(), ais('AT', 'T', '35')), ['aislamiento:AT']);
  });
  test('completar el otro devanado de una relación no marca todas las de AT', () => {
    assert.deepEqual(pruebasEditadas({}, rel('AT', '', '1.9'), rel('AT', 'MT', '0.19')), ['relacion:AT/MT']);
    assert.deepEqual(pruebasEditadas({}, rel('AT', '', '1.9'), rel('AT', 'MT', '1.9')), []);
    assert.deepEqual(pruebasEditadas({ editados: ['relacion:AT'] }, rel('AT', '', '1.9'), rel('AT', 'MT', '1.9')), ['relacion:AT/MT']);
  });
  test('cambiar solo el rótulo no es corregir el valor; pasarla a otro devanado, sí', () => {
    assert.deepEqual(pruebasEditadas({}, rel('AT', 'MT', '0.2'), rel('AT', 'MT (YNyn0)', '0.2')), []);
    assert.deepEqual(pruebasEditadas({}, rel('AT', 'MT', '0.2'), rel('AT', 'BT', '0.2')).sort(), ['relacion:AT/BT', 'relacion:AT/MT']);
  });
});

describe('reactancia: el cambio frente al ensayo anterior es un criterio de IEEE (p. 44)', () => {
  const z = (y, placa) => bloque('reactancia', 'Impedancia de cortocircuito', '%', serie('Impedancia', { 'AT-BT': placa ? { y, extra: { 'Placa (%)': placa } } : y }));
  const juntos = (...pares) => { const infs = pares.map(([ano, bs, mas]) => completarInforme({ ano, ...mas }, bs, DOS)); anotarCambios(infs); return infs; };
  const reactancia = (inf) => calificarPrueba('reactancia', inf, { kvs: DOS });
  test('la tarjeta, el estado vigente y la tendencia dicen lo mismo', () => {
    for (const mas of [{}, { tand: [{ code: 'CH', valor_pct: 0.3 }] }]) {
      const infs = juntos([2022, [z(10.1, 10)]], [2024, [z(10.6)], mas]), t = reactancia(infs[1]);
      assert.equal(t.estado, NARANJA); assert.match(t.texto, /cambió \+4\.95% desde el ensayo anterior/);
      assert.equal(informeVigente(infs).ano, 2024);
      assert.equal(estadoVigente(infs, { kvs: DOS }), NARANJA);
      assert.equal(analisisTendencia(infs, { kvs: DOS }).find((x) => x.key === 'reactancia').estado, NARANJA);
      assert.deepEqual(t.cuerpos.map((c) => [c.id, c.estado.nivel]), [['NETA', -1], ['IEEE', 2]]);
    }
  });
  test('hasta 2 % no es significativo, de 2 a 3 % se vigila, y dentro de placa también cuenta', () => {
    assert.equal(reactancia(juntos([2022, [z(10)]], [2024, [z(10.15)]])[1]).estado, VERDE);
    assert.equal(reactancia(juntos([2022, [z(10)]], [2024, [z(10.25)]])[1]).estado, AMBAR);
    assert.equal(reactancia(juntos([2022, [z(9.8, 10)]], [2024, [z(10.29, 10)]])[1]).estado, NARANJA);
    assert.match(reactancia(juntos([2022, [z(10, 10)]], [2024, [z(9, 10)]])[1]).texto, /^10% · cambió -10%/);
  });
  test('sin un ensayo anterior comparable no cambia nada', () => {
    const [a] = juntos([2024, [z(10.1, 10)]]);
    assert.equal(reactancia(a).estado, VERDE);
    const infs = juntos([2022, [z(10)]], [2024, [z(10.6)]]);
    infs.shift(); anotarCambios(infs); // borraron el informe anterior
    assert.ok(reactancia(infs[0]).estado.nivel < 0);
  });
  test('el detalle del bloque usa el cambio de SUS tomas', () => {
    const otro = { ...z(8.1, 8), titulo: 'Impedancia de cortocircuito AT/MT', series: [serie('Impedancia', { 'AT-MT': { y: 8.1, extra: { 'Placa (%)': 8 } } })] };
    const infs = juntos([2022, [z(10, 10), otro]], [2024, [z(9.71, 9.7), otro]]);
    const cambios = infs[1].medido.reactancia.cambios, bs = conCriterios({ bloques: [z(9.6, 9.7), otro] }, DOS, { ano: 2024, cambios: { ...cambios, ...Object.fromEntries(Object.keys(cambios).filter((k) => /at-bt/.test(k)).map((k) => [k, -4])) } }).bloques;
    assert.deepEqual(bs.map((b) => medirBloque(b).mn.consolidado), [NARANJA, VERDE]);
  });
});

describe('lo que se lee sin IA', () => {
  const lee = (t) => medicionesDelLector(extraerMediciones(t));
  const tand = (t) => Object.fromEntries(lee(t).tand.map((x) => [x.code, x.valor_pct]));
  const suelto = (t) => lee(t).sin_confirmar || {};
  const FP = 'CH 0.32 % CHL 0.30 % CL 0.35 %. ';
  test('el límite de la norma no es la tan δ ni la excitación medida', () => {
    assert.deepEqual(tand('Factor de potencia del aislamiento a 10 kV, corregido a 20 °C. CH (≤ 0.5 %) 0.82 %. CHL (≤ 0.5 %) 0.31 %. CL (≤ 0.5 %) 1.35 %.'), { CH: 0.82, CHL: 0.31, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia. Criterio NETA para CH, CHL y CL: ≤ 0.5 %. Resultados: CH 0.82 % CHL 0.31 % CL 1.35 %'), { CH: 0.82, CHL: 0.31, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia. ' + FP), { CH: 0.32, CHL: 0.3, CL: 0.35 });
    for (const t of ['Corriente de excitación AT a 10 kV. Criterio IEEE C57.152: diferencia ≤ 10 %. H1 12.1 mA H2 8.3 mA H3 19.4 mA', 'Corriente de excitación AT. H1 12.1 mA H2 8.3 mA H3 19.4 mA. Diferencia máxima permitida 10 %']) {
      const d = lee(t).excitacion; assert.ok(d && d.delta_pct > 30, `${t}: ${JSON.stringify(d)}`);
    }
  });
  test('la prueba nombrada antes en el índice no esconde su medida', () => {
    assert.equal(suelto(FP + 'Resistencia de devanados: se compara el valor máximo y el mínimo de las tres fases en cada posición. Desbalance 6.4 %').resistencia, 6.4);
    assert.equal(suelto('Contenido: relación de transformación y su desviación frente a la placa, conclusiones del ensayo. ' + FP + 'Relación de transformación AT/BT: desviación 0.72 %').relacion, 0.72);
  });
  test('el aislamiento en MΩ: vale el «mínimo medido», no el mínimo que pide la norma', () => {
    for (const [t, v] of [['Resistencia de aislamiento: valor mínimo medido 350 MΩ (BT a tierra)', 0.35], ['Resistencia de aislamiento (mínimo según NETA 5000 MΩ). Aislamiento AT-Tierra 12500 MΩ, aislamiento BT-Tierra 350 MΩ', 0.35],
      ['Resistencia de aislamiento mínima obtenida: 420 MΩ', 0.42], ['Resistencia de aislamiento: valor mínimo medido 0.35 GΩ', 0.35]]) assert.equal(suelto(FP + t).aislamiento, v, t);
  });
  test('en una tabla, el límite o el veredicto de una fila no borra la lectura de la siguiente', () => {
    for (const t of ['AT-T 15 GΩ ≥ 5 GΩ BT-T 0.4 GΩ ≥ 5 GΩ', 'AT-T 15 GΩ Aceptable BT-T 0.4 GΩ Deficiente', 'AT-T 15 GΩ Cumple norma BT-T 0.4 GΩ No cumple', 'AT-T 15 GΩ Normal BT-T 0.4 GΩ Bajo']) assert.equal(suelto(FP + 'Resistencia de aislamiento ' + t).aislamiento, 0.4, t);
    for (const [t, v] of [['% Dif (límite ±0.5%) 1 3.188 3.212 0.75 2 3.110 3.112 0.06', 0.75], ['Toma Medida Calculada % Dif Límite 1 3.212 3.188 0.75 ±0.5 2 3.112 3.110 0.06 ±0.5 3 3.055 3.036 0.62 ±0.5', 0.75],
      ['desviación máxima admisible 0.5 %. Toma 5: medida 3.188, calculada 3.190, desviación 0.06 %', 0.06]]) assert.equal(suelto(FP + 'Relación de transformación ' + t).relacion, v, t);
  });
  test('no aprueba la prueba hasta que alguien lo confirme, sección por sección', () => {
    const inf = { ano: 2024, tand: [{ code: 'CH', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.35 }], excitacion: { delta_ext_pct: 4 }, sin_confirmar: { resistencia: 6.2 }, resistencia: [{ devanado: 'BT', delta_max_pct: 0.5 }], pdf: { estado: 'extraido' } };
    for (const k of ['tand', 'excitacion', 'resistencia']) assert.equal(calificarPrueba(k, inf, {}).estado, AMBAR, k);
    assert.equal(leidoSinConfirmar({ ...inf, editados: ['tand:CH'] }, 'tand'), 0.35);
    assert.equal(calificarPrueba('tand', { ...inf, editados: ['tand:CH', 'tand:CL'] }, {}).estado, VERDE);
    assert.equal(calificarPrueba('tand', { ...inf, tand: [{ code: 'CH', valor_pct: 1.4 }] }, {}).estado, ROJO, 'la duda no tapa un fuera de norma');
    assert.equal(analisisTendencia([inf], {}).find((x) => x.key === 'tand').estado, AMBAR);
    for (const k of ['tand', 'excitacion']) assert.equal(calificarPrueba(k, { ...inf, sin_confirmar: {}, pdf: { estado: 'procesado' }, editados: [] }, {}).estado, VERDE, k);
  });
});

describe('la tabla de tan δ sin corregir dice por qué no califica', () => {
  test('cuenta las lecturas excluidas', () => {
    const b = (titulo, nombre, o) => bloque('tand', titulo, '%', serie(nombre, o));
    const bloques = conCriterios({ bloques: [b('FP a 10 kV corregido', 'FP 10 kV a 20 °C', { CH: 0.42, CHL: 0.31, CL: 0.38 }), b('FP a 2 kV', 'FP 2 kV', { CH: 1.3, CHL: 0.6, CL: 0.7 })] }, TRES, { ano: 2024 }).bloques;
    const inf = { ano: 2024, label: '2024', id: 'a', kvs: TRES, minNeta: 5, bloques };
    const filas = [...gruposDe('tand', [inf]).values()].flat().map((e) => filaDe('tand', inf, e.a, e.bloque));
    assert.deepEqual(filas.map((f) => [f.metrica, f.sinCorregir]).sort(), [[0.42, 0], [null, 3]].sort());
  });
});
