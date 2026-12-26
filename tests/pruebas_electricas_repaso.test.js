// Casos del último repaso independiente (99 §285): rótulos que los informes traen de otra
// manera, correcciones a mano que no deben tapar otra fila, y el lector local sin IA.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { completarInforme, unirTand, medirBloque } from '../assets/js/domain/pruebas_electricas_medicion.js';
import { esIP, tensionesKv } from '../assets/js/domain/pruebas_electricas_rotulos.js';
import { pruebasEditadas, marcaNucleo, leidoSinConfirmar } from '../assets/js/domain/pruebas_electricas_multinorma.js';
import { conCriterios } from '../assets/js/domain/pruebas_electricas_criterios.js';
import { informeVigente } from '../assets/js/domain/pruebas_electricas_bloques.js';
import { analisisTendencia, anotarCambios, bloquesTendencia } from '../assets/js/domain/pruebas_electricas_tendencia.js';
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
      const inf = { ano: 2024, label: '2024', id: 'a', kvs: TRES, minNeta: 5, bloques: [hoy, b] };
      const panel = [...gruposDe('tand', [inf]).values()].flat().map((e) => filaDe('tand', inf, e.a, e.bloque).ev.consolidado);
      const detalle = conCriterios({ bloques: [hoy, b] }, TRES, { ano: 2024 }).bloques.map((x) => medirBloque(x).mn.consolidado);
      assert.ok(panel.includes(ROJO) && detalle.includes(ROJO), `${nombre}: «Valores por prueba» y el detalle también lo dicen`);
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

describe('tan δ: qué lectura es de hoy y de qué sección', () => {
  const FP = 'Factor de potencia por sección';
  test('el valor de fábrica o de otro año en una columna del mismo punto tampoco corrige', () => {
    for (const k of ['FP de fábrica a 20 °C (%)', 'Fábrica (20 °C)', 'FP 2019 a 20 °C', 'FP previo a 20 °C']) {
      da('tand', [bloque('tand', FP, '%', serie('Tan δ @ 10 kV', { CH: { y: 1.3, extra: { [k]: 0.3 } }, CL: 0.3 }))], ROJO, { tand: [{ code: 'CH', valor_pct: 1.3 }] }, TRES, k);
    }
    da('tand', [bloque('tand', FP, '%', serie('Tan δ @ 10 kV', { CH: { y: 1.3, extra: { 'FP corregido 20 °C 2024': 0.3 } }, CL: 0.3 }))], VERDE);
  });
  test('un título de «comparación con fábrica» no descarta la corrección de hoy', () => {
    const caliente = bloque('tand', 'Factor de potencia medido a 45 °C', '%', serie('FP 10 kV', { CH: 0.72, CHL: 0.6, CL: 0.62 })), hoy = { CH: 0.38, CHL: 0.3, CL: 0.33 }, antes = { CH: 0.3, CHL: 0.3, CL: 0.3 };
    for (const [titulo, ...series] of [['FP corregido a 20 °C – comparación con fábrica', serie('FP a 20 °C (2024)', hoy), serie('Fábrica a 20 °C', antes)], ['Factor de potencia a 20 °C: comparación con el ensayo anterior', serie('FP a 20 °C (2024)', hoy), serie('FP a 20 °C (2019)', antes)],
      ['Factor de potencia corregido a 20 °C – pruebas previas a la energización', serie('FP a 20 °C', hoy)], ['FP corregido', serie('FP a 20 °C (curva de fábrica)', hoy)]]) da('tand', [caliente, bloque('tand', titulo, '%', ...series)], VERDE, {}, TRES, titulo);
  });
  test('un título que nombra todas las secciones no dice de cuál es cada fila', () => {
    const b = (h, l) => [bloque('tand', FP + ' (CH, CHL, CL)', '%', serie('Tan δ @ 10 kV', { 'AT–T': h, 'AT–MT': 0.25, 'MT–T': l }))];
    da('tand', b(1.4, 1.2), ROJO, { tand: [{ code: 'CH', valor_pct: 0.3 }, { code: 'CL', valor_pct: 0.45 }], editados: ['tand:CH'] });
    da('tand', b(0.3, 3.1), VERDE, { tand: [{ code: 'CL', valor_pct: 0.31 }], editados: ['tand:CL'] });
    da('tand', [bloque('tand', 'Factor de potencia CL', '%', serie('FP', { '10 kV': 3.1 }))], VERDE, { tand: [{ code: 'CL', valor_pct: 0.31 }], editados: ['tand:CL'] });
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
  test('sin tensiones de placa, MT y BT en bloques separados siguen siendo dos devanados', () => {
    const rel = (t, d) => bloque('relacion', 'Relación de transformación ' + t, '', ...['A', 'B', 'C'].map((f) => serie('Fase ' + f, { 1: { y: 3, extra: { '%DIF': d } } })));
    da('relacion', [rel('AT/MT', 2.5), rel('AT/BT', 1.4)], ROJO, { relacion: [{ devanado: 'AT', asociado: 'MT', desviacion_pct: 0.1 }], editados: ['relacion:AT/MT'] }, []);
    const res = (d, c) => bloque('resistencia', 'Resistencia de devanados ' + d, 'mΩ', serie('Fase A', { 1: 100 }), serie('Fase B', { 1: 100.1 }), serie('Fase C', { 1: c }));
    da('resistencia', [res('AT', 100.2), res('MT', 120), res('BT', 113)], ROJO, { resistencia: [{ devanado: 'MT', delta_max_pct: 0.4 }], editados: ['resistencia:MT'] }, []);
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
    for (const t of ['Aislamiento del núcleo y herrajes (500 V CC)', 'Resistencia de aislamiento núcleo–herrajes–tanque (500 V)']) da('nucleo', [bloque('nucleo', t, 'MΩ', serie('Aislamiento (MΩ)', { '1 min': 4 }))], VERDE, inf, TRES, t);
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
  test('el par escrito con letras es ese par, no «AT» a secas', () => {
    for (const [d, a] of [['P', 'S'], ['H', 'X'], ['P', 'Sec.'], ['AT', 'MT']]) {
      assert.deepEqual(pruebasEditadas({}, m(), ais(d, a, '40')), ['aislamiento:AT/MT'], `${d}–${a}`);
      assert.deepEqual(pruebasEditadas({}, m(), rel(d, a, '0.2')), ['relacion:AT/MT'], `${d}–${a}`);
    }
    const pdf = [bloque('aislamiento', 'Aislamiento', 'GΩ', serie('1 min', { 'AT-MT': 30, 'AT-T': 0.4, 'MT-T': 30 }))];
    da('aislamiento', pdf, NARANJA, { aislamiento: [{ devanado: 'P', asociado: 'S', gohm: 30 }], editados: pruebasEditadas({}, m(), ais('P', 'S', '30')) }, [110, 34.5]);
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
  test('se compara con el último ensayo de la MISMA conexión, no con el inmediatamente anterior', () => {
    const zp = (y, placa, x) => bloque('reactancia', 'Impedancia de cortocircuito', '%', serie('Impedancia', { [x]: { y, extra: { 'Placa (%)': placa } } }));
    const movil = juntos([2023, [zp(10.52, 10.5, 'AT–MT')], { identidad: { tensiones: '110 / 34.5 / 13.8 kV' } }], [2024, [zp(11.6, 11.55, 'AT–MT')], { identidad: { tensiones: '66 / 34.5 / 13.8 kV' } }]);
    assert.equal(reactancia(movil[1]).estado, VERDE, 'el móvil a 110 kV y a 66 kV no se comparan');
    const infs = juntos([2020, [zp(9.75, 10, 'AT–MT')]], [2022, [zp(6, 6, 'AT–BT')]], [2024, [zp(10.25, 10, 'AT–MT')]]);
    assert.match(reactancia(infs[2]).texto, /cambió \+5\.13% desde el ensayo anterior/);
    const t = analisisTendencia(infs, { kvs: DOS }).find((x) => x.key === 'reactancia');
    assert.deepEqual([t.estado, t.cambios.at(-1).delta], [NARANJA, 5.13]);
  });
  test('el detalle del bloque usa el cambio de SUS tomas', () => {
    const otro = { ...z(8.1, 8), titulo: 'Impedancia de cortocircuito AT/MT', series: [serie('Impedancia', { 'AT-MT': { y: 8.1, extra: { 'Placa (%)': 8 } } })] };
    const infs = juntos([2022, [z(10, 10), otro]], [2024, [z(9.71, 9.7), otro]]);
    const cambios = infs[1].medido.reactancia.cambios, bs = conCriterios({ bloques: [z(9.6, 9.7), otro] }, DOS, { ano: 2024, cambios: { ...cambios, ...Object.fromEntries(Object.keys(cambios).filter((k) => /at-bt/.test(k)).map((k) => [k, -4])) } }).bloques;
    assert.deepEqual(bs.map((b) => medirBloque(b).mn.consolidado), [NARANJA, VERDE]);
  });
});

describe('el informe vigente es el último que dice algo de la unidad', () => {
  const viejo = [2022, [], { tand: [{ code: 'CH', valor_pct: 0.3 }] }];
  const junta = (...pares) => { const infs = pares.map(([ano, bs, mas]) => completarInforme({ ano, ...mas }, bs, DOS)); anotarCambios(infs); return infs; };
  const z = (y) => bloque('reactancia', 'Impedancia de cortocircuito', '%', serie('Impedancia', { 'AT-BT': y }));
  test('aunque solo traiga el IP, la capacitancia de un buje o una reactancia que cambió', () => {
    for (const [infs, estado] of [
      [junta([2022, [z(10)], viejo[2]], [2024, [z(10.25)]]), AMBAR],
      [junta(viejo, [2024, [bloque('aislamiento', 'Índice de polarización', '', serie('IP', { 'AT-T': 0.8 }))]]), ROJO],
      [junta(viejo, [2024, [bloque('bushing', 'Capacitancia C1 de bujes', 'pF', serie('C1', { H1: { y: 448, extra: { 'C1 placa (pF)': 400 } } }))]]), NARANJA]]) {
      assert.equal(informeVigente(infs).ano, 2024);
      assert.equal(estadoVigente(infs, { kvs: DOS }), estado);
      assert.ok(analisisTendencia(infs, { kvs: DOS }).some((x) => x.estado === estado), 'Tendencia también lo dice');
    }
    // Una reactancia que apenas cambió no tapa el tan δ malo del informe anterior.
    const infs = junta([2022, [z(10)], { tand: [{ code: 'CH', valor_pct: 1.35 }] }], [2024, [z(10.05)]]);
    assert.equal(estadoVigente(infs, { kvs: DOS }), ROJO);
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
  test('el veredicto o la norma delante del número no lo convierten en límite', () => {
    assert.deepEqual(tand('Factor de potencia del aislamiento a 10 kV. CH: Aceptable (0.32 %). CHL: Aceptable (0.30 %). CL: No aceptable (1.35 %).'), { CH: 0.32, CHL: 0.3, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia. CH dentro de norma 0.32 % CHL dentro de norma 0.30 % CL fuera de norma 1.35 %'), { CH: 0.32, CHL: 0.3, CL: 1.35 });
    assert.deepEqual(tand('Factor de potencia de CH según IEEE: 0.32 %, de CL según IEEE: 1.35 %'), { CH: 0.32, CL: 1.35 });
    assert.equal(tand('Conclusiones: el factor de potencia CL supera el límite, 1.35 %, y se recomienda secado. CH 0.32 % CHL 0.30 %').CL, 1.35);
    assert.equal(tand('Factor de potencia. CH Aceptable 0.32 % Humedad relativa 6 %').CH, 0.32);
    const exc = (t) => lee(t).excitacion.delta_pct;
    assert.equal(exc('Corriente de excitación AT a 10 kV. Desbalance fuera de norma 14 %.'), 14);
    assert.equal(exc('Corriente de excitación. Diferencia máxima permitida 10 %. Diferencia medida 14 %'), 14);
    for (const c of ['La diferencia no debe exceder 10 %.', 'Criterio: diferencia menor al 10 %.', 'Diferencia máxima 10 %.']) assert.equal(exc(`Corriente de excitación. ${c} H1 12.1 mA H2 8.3 mA H3 19.4 mA`), 37.63, c);
  });
  test('«máx.», «lím.», «menor a» y «normativo» son el límite, y cada sección lee la suya', () => {
    for (const l of ['máx.', 'lím.', 'menor a', '≤']) assert.deepEqual(tand(`Factor de potencia. CH (${l} 0.5 %) 0.82 % CHL (${l} 0.5 %) 0.31 % CL (${l} 0.5 %) 1.35 %`), { CH: 0.82, CHL: 0.31, CL: 1.35 }, l);
    assert.deepEqual(tand('Factor de potencia. Criterio: el FP de AT-Tierra, AT-BT y BT-Tierra debe ser ≤ 0.5 %. Resultados: AT-Tierra 0.32 %, AT-BT 0.30 %, BT-Tierra 1.35 %'), { CH: 0.32, CHT: 0.3, CT: 1.35 });
    for (const [t, k, v] of [['Relación de transformación. Desviación máxima normativa 0.5 %. Desviación obtenida 0.82 %', 'relacion', 0.82], ['Resistencia de devanados. Desbalance normativo 2 %. Desbalance medido 5.6 %', 'resistencia', 5.6],
      ['Resistencia de aislamiento. Valor normativo 5 GΩ. AT-T 15 GΩ BT-T 12 GΩ', 'aislamiento', 12], ['Relación de transformación Toma Medida Calculada % Dif Límite: -0.5 % a +0.5 % 1 3.112 3.110 0.06 2 3.055 3.053 0.07', 'relacion', 0.07],
      ['Relación de transformación. Desviación máxima permitida: 0.5 %. Desviación medida: 0.72', 'relacion', 0.72], ['Relación de transformación. Desviación (%) (límite ± 0.5 %): 0.72', 'relacion', 0.72],
      ['Resistencia de devanados. Desbalance (%), límite 2 %: AT 5.6 BT 1.1', 'resistencia', 5.6], ['Resistencia de devanados. El desbalance no debe exceder 2 %. Desbalance obtenido 5.6 %', 'resistencia', 5.6]]) assert.equal(suelto(t)[k], v, t);
  });
  test('los miles de MΩ se leen enteros y no tapan la lectura baja', () => {
    for (const [t, v] of [['12000 MΩ', 12], ['12.000 MΩ', 12], ['12,000 MΩ', 12], ['9500 MΩ', 9.5], ['12000 MΩ BT-Tierra 350 MΩ', 0.35], ['12000 MΩ ≥ 5000 MΩ', 12], ['0.350 MΩ', 0.00035]]) assert.equal(suelto('Resistencia de aislamiento AT-Tierra ' + t).aislamiento, v, t);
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
    for (const x of [inf, { ano: 2024, resistencia: [{ devanado: 'AT', delta_max_pct: 1.2, verificar: true }] }]) for (const g of bloquesTendencia([x])) assert.equal(medirBloque(g).mn.consolidado, AMBAR, 'la gráfica de Tendencia: ' + g.titulo);
    assert.equal(analisisTendencia([inf], {}).find((x) => x.key === 'tand').estado, AMBAR);
    // Lo sano de antes ya no vale si el último trae una lectura sin confirmar.
    const nuevo = { ano: 2024, sin_confirmar: { resistencia: 6.4 }, pdf: { estado: 'extraido' } };
    assert.equal(analisisTendencia([{ ano: 2022, resistencia: [{ devanado: 'AT', delta_max_pct: 0.4 }] }, nuevo], {}).find((x) => x.key === 'resistencia').estado, AMBAR);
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
